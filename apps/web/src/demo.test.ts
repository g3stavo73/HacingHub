import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendDemoExchange,
  clearDemoThread,
  DEMO_THREAD_KEY,
  demoReply,
  loadDemoThread,
  saveDemoThread,
  type DemoMessage,
} from './demo';

/** Minimal localStorage stand-in: vitest runs in node, which has none. */
function installLocalStorageStub() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

describe('demoReply', () => {
  it('is deterministic: the same prompt always gets the same reply', () => {
    const prompt = 'What is HacingHub?';
    expect(demoReply(prompt)).toBe(demoReply(prompt));
    // Case differs, so the echoed prompt differs — but the reply is still
    // fully determined by the input, with no randomness involved.
    expect(demoReply('what is hacinghub?')).toContain('what is hacinghub?');
  });

  it('says plainly that no model ran and echoes the prompt', () => {
    const reply = demoReply('What is HacingHub?');
    expect(reply).toContain('canned demo reply');
    expect(reply).toContain('no model ran');
    expect(reply).toContain('What is HacingHub?');
    // Honest about the path to real answers, with no fake model name.
    expect(reply).toContain('connect your own HacingHub server');
    expect(reply).not.toMatch(/gpt|claude|gemini|llama/i);
  });

  it('gives a coding-flavoured reply for code questions', () => {
    const reply = demoReply('How do I fix this TypeScript error in my function?');
    expect(reply).toContain('canned demo reply');
    expect(reply).toContain('no code was executed');
    expect(reply).not.toBe(demoReply('What is the weather like?'));
  });

  it('gives the general reply otherwise', () => {
    const reply = demoReply('What is the weather like?');
    expect(reply).toContain('no model ran in your browser');
    expect(reply).not.toContain('no code was executed');
  });

  it('truncates very long prompts in the echo', () => {
    const reply = demoReply('x'.repeat(400));
    expect(reply).toContain('…');
    expect(reply.length).toBeLessThan(400 + 800);
  });
});

describe('appendDemoExchange', () => {
  it('appends a user message and its demo reply', () => {
    const thread = appendDemoExchange([], 'Hello demo', 1000);
    expect(thread).toHaveLength(2);
    expect(thread[0]).toEqual({ role: 'user', content: 'Hello demo', at: 1000 });
    expect(thread[1]?.role).toBe('demo');
    expect(thread[1]?.content).toBe(demoReply('Hello demo'));
  });

  it('ignores blank prompts', () => {
    const thread: DemoMessage[] = [{ role: 'user', content: 'hi', at: 1 }];
    expect(appendDemoExchange(thread, '   ')).toBe(thread);
  });
});

describe('demo thread localStorage round-trip', () => {
  beforeEach(() => installLocalStorageStub());
  afterEach(() => clearDemoThread());

  it('starts empty, saves and loads the same thread', () => {
    expect(loadDemoThread()).toEqual([]);
    const thread = appendDemoExchange([], 'First demo question', 1700000000000);
    saveDemoThread(thread);
    expect(loadDemoThread()).toEqual(thread);
  });

  it('clears the stored thread', () => {
    saveDemoThread(appendDemoExchange([], 'Something', 5));
    expect(loadDemoThread()).toHaveLength(2);
    clearDemoThread();
    expect(loadDemoThread()).toEqual([]);
    expect(localStorage.getItem(DEMO_THREAD_KEY)).toBeNull();
  });

  it('ignores corrupt or malformed stored data instead of throwing', () => {
    localStorage.setItem(DEMO_THREAD_KEY, 'not json{');
    expect(loadDemoThread()).toEqual([]);
    localStorage.setItem(DEMO_THREAD_KEY, JSON.stringify([{ role: 'alien', content: 42 }]));
    expect(loadDemoThread()).toEqual([]);
    localStorage.setItem(DEMO_THREAD_KEY, JSON.stringify({ not: 'an array' }));
    expect(loadDemoThread()).toEqual([]);
  });
});
