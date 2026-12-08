/**
 * Client-side Demo mode for the no-server Cloud.
 *
 * When no server is connected there is no public hosted HacingHub API yet,
 * so no real model can run. The Dashboard hero composer still works in that
 * state, but only as a clearly-labelled demo: deterministic canned replies
 * generated right here in the browser, in the spirit of the server-side Demo
 * provider (apps/api/src/providers/mock.ts). Nothing here is presented as
 * real model output, nothing is sent anywhere, and the thread lives only in
 * this browser's localStorage.
 *
 * Pure functions only — no Firebase, no API imports — so this stays
 * unit-testable in node.
 */

export interface DemoMessage {
  role: 'user' | 'demo';
  content: string;
  /** Epoch milliseconds, for display ordering / time-ago labels. */
  at: number;
}

export const DEMO_THREAD_KEY = 'hacinghub.demoThread.v1';

/** Prompts that look like a coding question get the coding-flavoured reply. */
const CODE_HINTS = [
  'code',
  'coding',
  'function',
  'bug',
  'error',
  'debug',
  'compile',
  'typescript',
  'javascript',
  'python',
  'rust',
  'react',
  'sql',
  'regex',
  'algorithm',
  'api',
  'write a',
  'how do i',
  'how to',
  'fix',
  'refactor',
  'test',
];

function isCodePrompt(prompt: string): boolean {
  const lowered = prompt.toLowerCase();
  if (/[{}();]/.test(prompt) && /\w/.test(prompt)) return true;
  return CODE_HINTS.some((hint) => lowered.includes(hint));
}

function excerpt(prompt: string): string {
  const trimmed = prompt.trim();
  return trimmed.length > 280 ? `${trimmed.slice(0, 280)}…` : trimmed;
}

/**
 * Deterministic canned reply for a prompt. Same prompt, same reply — no
 * randomness, no fake "thinking", no fake model name. Every reply says
 * plainly that it is canned and that no model ran.
 */
export function demoReply(prompt: string): string {
  const quoted = excerpt(prompt);
  if (isCodePrompt(prompt)) {
    return [
      'This is a canned demo reply — no model ran, and no code was executed or checked.',
      '',
      `You asked about code: “${quoted}”`,
      '',
      'A real model would read your code, explain the problem and suggest a fix you can test. This demo cannot do any of that: it only echoes your prompt back with this fixed text.',
      '',
      'For real answers, connect your own HacingHub server (self-hosted) or use HacingHub Cloud once its hosted API is deployed.',
    ].join('\n');
  }
  return [
    'This is a canned demo reply — no model ran in your browser.',
    '',
    `You asked: “${quoted}”`,
    '',
    'A real model would answer from its training and the providers you connect. This demo only echoes your prompt back with this fixed text, so you can try the composer with no server.',
    '',
    'For real answers, connect your own HacingHub server (self-hosted) or use HacingHub Cloud once its hosted API is deployed.',
  ].join('\n');
}

/** Append a user prompt and its canned demo reply to a thread. Pure. */
export function appendDemoExchange(
  thread: DemoMessage[],
  prompt: string,
  at = Date.now(),
): DemoMessage[] {
  const trimmed = prompt.trim();
  if (!trimmed) return thread;
  return [
    ...thread,
    { role: 'user', content: trimmed, at },
    { role: 'demo', content: demoReply(trimmed), at },
  ];
}

function isDemoMessage(value: unknown): value is DemoMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    (message.role === 'user' || message.role === 'demo') &&
    typeof message.content === 'string' &&
    typeof message.at === 'number'
  );
}

function readStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Load the demo thread saved in this browser; [] when nothing is stored. */
export function loadDemoThread(): DemoMessage[] {
  const storage = readStorage();
  if (!storage) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(storage.getItem(DEMO_THREAD_KEY) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isDemoMessage);
}

/** Persist the demo thread in this browser only. Never sent anywhere. */
export function saveDemoThread(thread: DemoMessage[]): void {
  const storage = readStorage();
  if (!storage) return;
  try {
    storage.setItem(DEMO_THREAD_KEY, JSON.stringify(thread));
  } catch {
    // Storage full or unavailable (private mode): the demo still works
    // for this page load, it just is not persisted.
  }
}

/** Forget the demo thread in this browser. */
export function clearDemoThread(): void {
  const storage = readStorage();
  if (!storage) return;
  try {
    storage.removeItem(DEMO_THREAD_KEY);
  } catch {
    // Nothing to do: the in-memory thread is cleared by the caller.
  }
}
