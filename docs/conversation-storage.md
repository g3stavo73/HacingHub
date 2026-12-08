# Conversation storage (per-conversation SQL stores)

Each chat/conversation gets its **own local SQLite store** holding its
context. This is separate from the main app database (`hacinghub.db`),
which keeps conversations, messages, providers, settings and everything
else. The context stores hold the long context of a conversation — the
material the "Conversas" (Conversations) tab loads when you open a chat.

## Layout

```
<dataDir>/conversations/<userId>/<conversationId>/context-0001.sqlite
<dataDir>/conversations/<userId>/<conversationId>/context-0002.sqlite
...
```

- `<dataDir>` is the server data dir (`HACINGHUB_DATA_DIR`, default `data/`).
- One directory per conversation, nested under the **owning user's id**,
  so a user's stores are physically separated from every other user's.
- Segment files are numbered `context-0001.sqlite`, `context-0002.sqlite`,
  … in creation order. The number is part of the file name, never reused.
- Each file is a standalone SQLite database (WAL mode) with two tables:
  - `context_entries (id, seq, role, content, estimated_tokens, created_at)`
    — one row per context entry, `seq` ordering entries inside the file.
  - `context_meta (key, value)` — `conversation_id`, `user_id`, `segment`,
    `estimated_tokens` (running total for that file), `created_at`.

Deleting a conversation deletes its whole store directory. Nothing else
deletes store files.

## The token unit: estimated tokens

The limit unit is the **estimated token**, defined as:

```
estimated_tokens(content) = ceil(characters / 4)
```

where "characters" are Unicode code points (an emoji counts as one
character, not two UTF-16 units). This is a **rough estimate, not an exact
tokenizer count**: no real tokenizer runs here. English prose averages
roughly 4 characters per token, so the estimate is close for plain English
text; code, CJK text and emoji-heavy text will be under- or over-counted.
Every API response that reports token numbers also reports
`"tokenUnit": "estimated"` so clients never mistake the numbers for exact
counts. All token figures in this feature are estimates; treat them as
budgets, not measurements.

## Limit and rollover

- **Limit: 1,000,000 estimated tokens per store file**
  (`CONTEXT_TOKEN_LIMIT` in `apps/api/src/services/conversationContext.ts`).
- When appending an entry would push the current file past the limit, a
  **new file is created automatically** (rollover) and the entry goes
  there. The old file is kept, never deleted, never rewritten.
- A single entry larger than the limit is never split: it lands whole in a
  fresh segment file, and the *next* entry rolls over.
- Reading merges segments in chronological order; each returned entry
  carries its `segment` number, and reads can target one segment with
  `?segment=N`.
- Totals (`totalEstimatedTokens`, `totalEntries`) always cover the whole
  conversation across all segment files.

## Lazy loading

Context files are **only** opened by the explicit per-conversation context
endpoints (below). The conversation **list** (`GET /conversations`) and
**detail** (`GET /conversations/:id`) endpoints never open or create
context files — they read only the main app DB. In practice the stores
are loaded when the user opens the "Conversas" tab and asks for one
conversation's context; browsing the conversation list touches no store
file at all. Reading a conversation with no store returns an empty page
and creates nothing; a store is created on the first append.

## Per-user isolation

- Every operation first checks the main DB that the conversation belongs
  to the requesting user (`conversations.user_id`). Unknown and foreign
  conversations both return 404, so ids cannot be probed.
- Store paths are built only from validated ids (`[A-Za-z0-9_-]`, max 128
  chars), so a crafted id cannot escape the data dir (`..` is rejected).
- There is no cross-user access, no shared store, and no way for one user
  to list another user's store files through the API.

## Project folder and reasoning

Two 0.6.5 additions live on the conversation record in the main DB, not in
the context stores:

- `conversations.project_slug` (API field `project`) is an optional slug
  validated as `[A-Za-z0-9][A-Za-z0-9_-]{0,59}`. When set, the chat system
  prompt names `projects/<slug>` under the user's workspace, and the IDE,
  terminal and workspace panel scope to the same folder. When null, they
  use the workspace root. It is a directory scope, not a Git repository
  manager: nothing clones, branches or commits.
- `messages.reasoning` stores the provider's reasoning text separately from
  `content`. It is populated only when the adapter emits reasoning
  (`reasoning_content`, Anthropic thinking blocks or Gemini thought parts).
  History reloads it with the message; the app never synthesizes reasoning
  for a model that returned none.

Both fields are per-user data reached through the normal ownership checks:
the conversation must belong to the requesting user.

## API

All routes are under `/api` and require authentication.

| Route | Purpose |
| --- | --- |
| `GET /conversations/:id/context?limit=&offset=&segment=` | Load context entries on demand, oldest first. `limit` default 100, max 500; `offset` default 0; `segment` reads one file only. |
| `GET /conversations/:id/context/stats` | Size overview: per-segment entries, estimated tokens and file bytes, plus conversation totals and the current segment. |
| `POST /conversations/:id/context` | Append one entry: `{ "role": "user" \| "assistant" \| "system" \| "tool", "content": "..." }` (content max 1,000,000 chars). Returns the entry, its segment, whether it rolled over, and the running totals. |

Example stats response:

```json
{
  "conversationId": "cnv_…",
  "tokenLimit": 1000000,
  "tokenUnit": "estimated",
  "totalEstimatedTokens": 1234,
  "totalEntries": 12,
  "currentSegment": 1,
  "segmentCount": 1,
  "segments": [
    { "segment": 1, "file": "context-0001.sqlite", "estimatedTokens": 1234, "entries": 12, "bytes": 20480 }
  ]
}
```

## Honest limits

- **Local files only.** Stores live on the server's disk under the data
  dir. There is no hosted sync, no backup, no replication — if the data
  dir is lost, the context stores are lost with it. Copy the data dir to
  back them up.
- **Estimates, not exact counts.** Token numbers are chars/4 estimates
  (see above). Do not use them for billing or for exact model context
  windows; they are a storage budget.
- **No full-text search.** Entries are stored as plain rows ordered by
  `seq`; there is no FTS index and no search endpoint. Reads are paged
  chronological scans.
- **One writer at a time.** Appends take a short write transaction on the
  current segment file. Concurrent appends to the same conversation
  serialize on SQLite's busy timeout (5s); this is a single-server,
  local-file design, not a distributed store.
- **Chat messages are mirrored automatically.** Chat completions append
  their user and assistant messages into the conversation's context store
  (`mirrorMessageToContext` / `mirrorLatestUserMessage` in
  `apps/api/src/services/chat.ts`, best-effort — a store failure never
  fails the chat). The main `messages` table (what
  `GET /conversations/:id` returns) stays the source of truth for the
  conversation view; the store is the context archive. Agent-run messages
  are not mirrored yet — only chat completions.
- **No per-entry encryption at rest.** Store files sit beside the main DB
  under the same data-dir protections; anyone with read access to the
  server's data dir can read them. They are private per user at the API
  level, not encrypted per user on disk.
