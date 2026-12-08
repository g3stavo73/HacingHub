import fs from 'node:fs';
import path from 'node:path';
import type { Database } from '../db/database.js';
import { openDatabaseFile } from '../db/database.js';
import type { ConversationContextEntryRow } from '../db/rows.js';
import { badRequest, notFound } from '../http/errors.js';
import { newId, now } from '../lib/util.js';

/**
 * Per-conversation SQL context stores.
 *
 * Every chat/conversation gets its OWN local SQLite store holding its
 * context, kept under the owning user's private data dir:
 *
 *   <dataDir>/conversations/<userId>/<conversationId>/context-0001.sqlite
 *   <dataDir>/conversations/<userId>/<conversationId>/context-0002.sqlite
 *   ...
 *
 * Rules (see docs/conversation-storage.md for the full story):
 *
 * - Per-user isolation: the store lives under the owner's user id, and every
 *   operation first checks the main DB that the conversation belongs to that
 *   user (`conversations.user_id`). A user can never open another user's
 *   store, and ids are validated so they cannot escape the data dir.
 * - Token unit: the ESTIMATED TOKEN. Tokens are estimated, never counted
 *   with a real tokenizer: `estimateTokens(content) = ceil(characters / 4)`,
 *   where "characters" are Unicode code points. This is a rough estimate,
 *   not an exact tokenizer count.
 * - Limit: 1,000,000 estimated tokens per store file. When appending an
 *   entry would push the current file past the limit, a new file is created
 *   automatically (rollover) and the entry goes there. Old files are kept,
 *   never deleted or rewritten.
 * - Lazy loading: context files are ONLY opened by the explicit
 *   per-conversation context endpoints (`GET /conversations/:id/context`,
 *   `GET /conversations/:id/context/stats`, `POST /conversations/:id/context`).
 *   Conversation list/detail endpoints never touch them.
 * - Local only: plain files under the server data dir. No hosted sync, no
 *   cross-user access, no full-text search.
 */

/** Estimated-token budget of a single context store file. */
export const CONTEXT_TOKEN_LIMIT = 1_000_000;

/** How the token unit is measured. Always "estimated" — never exact. */
export const CONTEXT_TOKEN_UNIT = 'estimated' as const;

/** Roles a context entry may carry. */
export const CONTEXT_ROLES = ['system', 'user', 'assistant', 'tool'] as const;
export type ContextRole = (typeof CONTEXT_ROLES)[number];

/** File name for a segment: `context-0001.sqlite`, `context-0002.sqlite`, ... */
export function contextSegmentFileName(segment: number): string {
  return `context-${String(segment).padStart(4, '0')}.sqlite`;
}

const SEGMENT_FILE_RE = /^context-(\d{4,})\.sqlite$/;

/** Ids used as path segments must be plain, so they can never escape the data dir. */
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Estimate the token count of a piece of text.
 *
 * ESTIMATE, not an exact tokenizer count: characters / 4, rounded up, where
 * "characters" are Unicode code points (so an emoji counts as one character,
 * not two UTF-16 units). English prose averages roughly 4 characters per
 * token; code, CJK text and emoji-heavy text will be under- or over-counted.
 * Empty text estimates to 0.
 */
export function estimateTokens(content: string): number {
  return Math.ceil([...content].length / 4);
}

const CONTEXT_SCHEMA = `
CREATE TABLE IF NOT EXISTS context_entries (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  estimated_tokens INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_context_entries_seq ON context_entries(seq);

CREATE TABLE IF NOT EXISTS context_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export interface ConversationContextOptions {
  /** Server data dir; stores live under `<dataDir>/conversations/`. */
  dataDir: string;
  /**
   * Test-only override for the per-file estimated-token limit. Production
   * code never passes this (default: CONTEXT_TOKEN_LIMIT = 1,000,000).
   * It exists so tests can exercise rollover without writing a million
   * tokens. It is NOT reachable through any HTTP route or env var.
   */
  tokenLimit?: number;
}

export interface ContextEntry {
  id: string;
  segment: number;
  seq: number;
  role: string;
  content: string;
  estimatedTokens: number;
  createdAt: string;
}

export interface ContextSegmentStats {
  segment: number;
  file: string;
  estimatedTokens: number;
  entries: number;
  bytes: number;
}

export interface ConversationContextStats {
  conversationId: string;
  tokenLimit: number;
  tokenUnit: typeof CONTEXT_TOKEN_UNIT;
  totalEstimatedTokens: number;
  totalEntries: number;
  currentSegment: number;
  segmentCount: number;
  segments: ContextSegmentStats[];
}

export interface ContextReadResult {
  conversationId: string;
  /** The single segment read, or null when reading across all segments. */
  segment: number | null;
  entries: ContextEntry[];
  limit: number;
  offset: number;
  totalEntries: number;
  totalEstimatedTokens: number;
  tokenLimit: number;
  tokenUnit: typeof CONTEXT_TOKEN_UNIT;
}

export interface ContextAppendResult {
  entry: ContextEntry;
  segment: number;
  /** True when this append created a new segment file (rollover). */
  rolledOver: boolean;
  segmentEstimatedTokens: number;
  totalEstimatedTokens: number;
  tokenLimit: number;
  tokenUnit: typeof CONTEXT_TOKEN_UNIT;
}

function assertSafeId(value: string, label: string): void {
  if (!SAFE_ID_RE.test(value)) {
    throw badRequest(`${label} has an invalid format`);
  }
}

export class ConversationContextStore {
  private readonly db: Database;
  private readonly dataDir: string;
  private readonly tokenLimit: number;

  constructor(db: Database, options: ConversationContextOptions) {
    this.db = db;
    this.dataDir = options.dataDir;
    this.tokenLimit = options.tokenLimit ?? CONTEXT_TOKEN_LIMIT;
    if (!Number.isFinite(this.tokenLimit) || this.tokenLimit <= 0) {
      throw new Error('ConversationContextStore tokenLimit must be a positive number');
    }
  }

  /** Directory holding one conversation's store files. */
  conversationDir(userId: string, conversationId: string): string {
    assertSafeId(userId, 'userId');
    assertSafeId(conversationId, 'conversationId');
    return path.join(this.dataDir, 'conversations', userId, conversationId);
  }

  /** Segment numbers present on disk, ascending. Filesystem only — no SQLite opened. */
  listSegmentNumbers(userId: string, conversationId: string): number[] {
    const dir = this.conversationDir(userId, conversationId);
    if (!fs.existsSync(dir)) return [];
    const segments: number[] = [];
    for (const name of fs.readdirSync(dir)) {
      const match = SEGMENT_FILE_RE.exec(name);
      if (match) segments.push(Number(match[1]));
    }
    return segments.sort((a, b) => a - b);
  }

  /** True when at least one store file exists. Filesystem only — no SQLite opened. */
  storeExists(userId: string, conversationId: string): boolean {
    return this.listSegmentNumbers(userId, conversationId).length > 0;
  }

  /**
   * Ownership gate: every operation on a store first proves the conversation
   * belongs to the user in the main DB. Unknown or foreign conversations
   * look the same (404) so ids cannot be probed.
   */
  assertOwnership(userId: string, conversationId: string): void {
    const row = this.db.get<{ id: string }>(
      'SELECT id FROM conversations WHERE id = ? AND user_id = ?',
      conversationId,
      userId,
    );
    if (!row) throw notFound('Conversation not found');
  }

  private openSegment(userId: string, conversationId: string, segment: number): Database {
    const file = path.join(
      this.conversationDir(userId, conversationId),
      contextSegmentFileName(segment),
    );
    const db = openDatabaseFile(file, CONTEXT_SCHEMA);
    db.run(
      `INSERT OR IGNORE INTO context_meta (key, value) VALUES
         ('conversation_id', ?), ('user_id', ?), ('segment', ?), ('created_at', ?)`,
      conversationId,
      userId,
      String(segment),
      now(),
    );
    return db;
  }

  private segmentTotals(db: Database): { estimatedTokens: number; entries: number } {
    const meta = db.get<{ value: string }>(
      "SELECT value FROM context_meta WHERE key = 'estimated_tokens'",
    );
    const count = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM context_entries');
    return {
      estimatedTokens: meta ? Number(meta.value) || 0 : 0,
      entries: count?.n ?? 0,
    };
  }

  private setSegmentTotal(db: Database, total: number): void {
    db.run(
      "INSERT INTO context_meta (key, value) VALUES ('estimated_tokens', ?) " +
        'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      String(total),
    );
  }

  /**
   * Append one context entry. Creates the store (and its directory) on first
   * use. When the entry would push the current file past the token limit,
   * a new segment file is created automatically and the entry goes there;
   * the old file is kept untouched. A single entry larger than the limit is
   * never split — it lands whole in a fresh segment.
   */
  append(
    userId: string,
    conversationId: string,
    role: string,
    content: string,
  ): ContextAppendResult {
    this.assertOwnership(userId, conversationId);
    if (!CONTEXT_ROLES.includes(role as ContextRole)) {
      throw badRequest(`Unknown context role: ${role}`);
    }
    if (typeof content !== 'string') throw badRequest('Context content must be a string');
    const tokens = estimateTokens(content);

    const dir = this.conversationDir(userId, conversationId);
    fs.mkdirSync(dir, { recursive: true });
    const segments = this.listSegmentNumbers(userId, conversationId);
    let segment = segments.length ? segments[segments.length - 1]! : 1;
    let rolledOver = false;

    if (segments.length) {
      const current = this.openSegment(userId, conversationId, segment);
      try {
        const totals = this.segmentTotals(current);
        if (totals.entries > 0 && totals.estimatedTokens + tokens > this.tokenLimit) {
          segment += 1;
          rolledOver = true;
        }
      } finally {
        current.close();
      }
    }

    const db = this.openSegment(userId, conversationId, segment);
    try {
      const result = db.transaction(() => {
        const totals = this.segmentTotals(db);
        const seqRow = db.get<{ maxSeq: number | null }>(
          'SELECT MAX(seq) AS maxSeq FROM context_entries',
        );
        const seq = (seqRow?.maxSeq ?? 0) + 1;
        const id = newId('ctx');
        const createdAt = now();
        db.run(
          'INSERT INTO context_entries (id, seq, role, content, estimated_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          id,
          seq,
          role,
          content,
          tokens,
          createdAt,
        );
        const segmentTotal = totals.estimatedTokens + tokens;
        this.setSegmentTotal(db, segmentTotal);
        const entry: ContextEntry = {
          id,
          segment,
          seq,
          role,
          content,
          estimatedTokens: tokens,
          createdAt,
        };
        return { entry, segmentTotal };
      });
      const totalEstimatedTokens = this.totalEstimatedTokens(userId, conversationId);
      return {
        entry: result.entry,
        segment,
        rolledOver,
        segmentEstimatedTokens: result.segmentTotal,
        totalEstimatedTokens,
        tokenLimit: this.tokenLimit,
        tokenUnit: CONTEXT_TOKEN_UNIT,
      };
    } finally {
      db.close();
    }
  }

  /** Sum of estimated tokens across all segment files (opens each file). */
  totalEstimatedTokens(userId: string, conversationId: string): number {
    let total = 0;
    for (const segment of this.listSegmentNumbers(userId, conversationId)) {
      const db = this.openSegment(userId, conversationId, segment);
      try {
        total += this.segmentTotals(db).estimatedTokens;
      } finally {
        db.close();
      }
    }
    return total;
  }

  /**
   * Read context entries, oldest first. Lazy: files are opened only by this
   * explicit call. Reading a conversation with no store returns an empty
   * page and creates nothing. Pass `segment` to read one file only.
   * Paging is applied across segments in chronological order.
   */
  read(
    userId: string,
    conversationId: string,
    options: { limit?: number; offset?: number; segment?: number } = {},
  ): ContextReadResult {
    this.assertOwnership(userId, conversationId);
    const limit = Math.min(500, Math.max(1, Math.floor(options.limit ?? 100) || 100));
    const offset = Math.max(0, Math.floor(options.offset ?? 0) || 0);
    const segments =
      options.segment !== undefined
        ? [options.segment]
        : this.listSegmentNumbers(userId, conversationId);

    // Totals always cover the whole conversation, even for a single-segment read.
    let totalEntries = 0;
    let totalEstimatedTokens = 0;
    for (const segment of this.listSegmentNumbers(userId, conversationId)) {
      const filePath = path.join(
        this.conversationDir(userId, conversationId),
        contextSegmentFileName(segment),
      );
      if (!fs.existsSync(filePath)) continue;
      const db = openDatabaseFile(filePath, CONTEXT_SCHEMA);
      try {
        const totals = this.segmentTotals(db);
        totalEntries += totals.entries;
        totalEstimatedTokens += totals.estimatedTokens;
      } finally {
        db.close();
      }
    }

    const entries: ContextEntry[] = [];
    let remainingOffset = offset;
    let remainingLimit = limit;
    for (const segment of segments) {
      const file = path.join(
        this.conversationDir(userId, conversationId),
        contextSegmentFileName(segment),
      );
      if (!fs.existsSync(file)) continue;
      const db = openDatabaseFile(file, CONTEXT_SCHEMA);
      try {
        const totals = this.segmentTotals(db);
        if (remainingLimit <= 0) continue;
        if (remainingOffset >= totals.entries) {
          remainingOffset -= totals.entries;
          continue;
        }
        const rows = db.all<ConversationContextEntryRow>(
          'SELECT * FROM context_entries ORDER BY seq ASC LIMIT ? OFFSET ?',
          remainingLimit,
          remainingOffset,
        );
        remainingOffset = 0;
        remainingLimit -= rows.length;
        for (const row of rows) {
          entries.push({
            id: row.id,
            segment,
            seq: row.seq,
            role: row.role,
            content: row.content,
            estimatedTokens: row.estimated_tokens,
            createdAt: row.created_at,
          });
        }
      } finally {
        db.close();
      }
    }
    return {
      conversationId,
      segment: options.segment ?? null,
      entries,
      limit,
      offset,
      totalEntries,
      totalEstimatedTokens,
      tokenLimit: this.tokenLimit,
      tokenUnit: CONTEXT_TOKEN_UNIT,
    };
  }

  /** Per-file size/token stats. Explicit call only — opens every segment file. */
  stats(userId: string, conversationId: string): ConversationContextStats {
    this.assertOwnership(userId, conversationId);
    const segments: ContextSegmentStats[] = [];
    let totalEstimatedTokens = 0;
    let totalEntries = 0;
    for (const segment of this.listSegmentNumbers(userId, conversationId)) {
      const file = contextSegmentFileName(segment);
      const filePath = path.join(this.conversationDir(userId, conversationId), file);
      const db = openDatabaseFile(filePath, CONTEXT_SCHEMA);
      try {
        const totals = this.segmentTotals(db);
        totalEstimatedTokens += totals.estimatedTokens;
        totalEntries += totals.entries;
        segments.push({
          segment,
          file,
          estimatedTokens: totals.estimatedTokens,
          entries: totals.entries,
          bytes: fs.existsSync(filePath) ? fs.statSync(filePath).size : 0,
        });
      } finally {
        db.close();
      }
    }
    return {
      conversationId,
      tokenLimit: this.tokenLimit,
      tokenUnit: CONTEXT_TOKEN_UNIT,
      totalEstimatedTokens,
      totalEntries,
      currentSegment: segments.length ? segments[segments.length - 1]!.segment : 0,
      segmentCount: segments.length,
      segments,
    };
  }

  /**
   * Delete a conversation's whole store directory (all segment files).
   * Best-effort cleanup for conversation deletion: never throws, so a
   * filesystem problem cannot fail the API delete. Rollover never calls
   * this — old segment files are kept, not deleted.
   */
  deleteStore(userId: string, conversationId: string): void {
    try {
      const dir = this.conversationDir(userId, conversationId);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best effort only; the conversation row is already gone.
    }
  }
}
