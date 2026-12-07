import type { MessageView } from '@hacinghub/shared';

export interface OutputSettings {
  json: boolean;
  quiet: boolean;
  color: boolean;
}

let settings: OutputSettings = { json: false, quiet: false, color: false };

export function configureOutput(next: OutputSettings): void {
  settings = next;
}

export function outputSettings(): OutputSettings {
  return settings;
}

const CODES = {
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  red: '\u001b[31m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  blue: '\u001b[34m',
  magenta: '\u001b[35m',
  cyan: '\u001b[36m',
  gray: '\u001b[90m',
} as const;

function paint(code: keyof typeof CODES, value: string): string {
  return settings.color ? `${CODES[code]}${value}${CODES.reset}` : value;
}

export const color = {
  bold: (value: string) => paint('bold', value),
  dim: (value: string) => paint('dim', value),
  red: (value: string) => paint('red', value),
  green: (value: string) => paint('green', value),
  yellow: (value: string) => paint('yellow', value),
  blue: (value: string) => paint('blue', value),
  magenta: (value: string) => paint('magenta', value),
  cyan: (value: string) => paint('cyan', value),
  gray: (value: string) => paint('gray', value),
};

export function write(value: string): void {
  if (!settings.quiet) process.stdout.write(value);
}

export function line(value = ''): void {
  write(`${value}\n`);
}

export function heading(value: string): void {
  line(color.bold(value));
}

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function printError(message: string): void {
  process.stderr.write(`${color.red('error')} ${message}\n`);
}

export function printWarning(message: string): void {
  process.stderr.write(`${color.yellow('warning')} ${message}\n`);
}

export function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

export function truncate(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1))}…`;
}

export type Align = 'left' | 'right';

export function printTable(
  headers: string[],
  rows: string[][],
  options: { align?: Align[]; maxWidth?: number[] } = {},
): void {
  if (settings.json) {
    printJson(rows);
    return;
  }
  if (rows.length === 0) {
    line(color.dim('No rows.'));
    return;
  }
  const align = options.align ?? headers.map(() => 'left' as Align);
  const widths = headers.map((header, index) => {
    const cap = options.maxWidth?.[index] ?? 60;
    return Math.min(
      cap,
      Math.max(
        stripAnsi(header).length,
        ...rows.map((row) => stripAnsi(row[index] ?? '').length),
      ),
    );
  });
  const renderRow = (row: string[]): string =>
    row
      .map((cell, index) => {
        const width = widths[index]!;
        const plain = stripAnsi(cell);
        const visible = truncate(plain, width);
        const padding = ' '.repeat(Math.max(0, width - visible.length));
        const content = visible === plain ? cell : visible;
        return align[index] === 'right' ? `${padding}${content}` : `${content}${padding}`;
      })
      .join('  ')
      .trimEnd();
  line(color.dim(renderRow(headers)));
  line(color.dim(widths.map((width) => '─'.repeat(width)).join('  ')));
  for (const row of rows) line(renderRow(row));
}

export function printKeyValues(entries: Array<[string, string]>): void {
  if (settings.json) {
    printJson(Object.fromEntries(entries));
    return;
  }
  const width = Math.max(...entries.map(([key]) => key.length));
  for (const [key, value] of entries) {
    line(`${color.dim(key.padEnd(width))}  ${value}`);
  }
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function formatCost(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '$0';
  if (value < 0.0001) return `$${value.toExponential(2)}`;
  return `$${value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')}`;
}

export function formatDuration(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86400)}d ago`;
}

export interface ConversationExport {
  exportedAt?: string;
  conversation: {
    id: string;
    title: string;
    systemPrompt?: string | null;
    createdAt?: string;
    params?: Record<string, unknown>;
  };
  messages: MessageView[];
}

export function formatConversationMarkdown(exported: ConversationExport): string {
  const { conversation, messages } = exported;
  const lines: string[] = [`# ${conversation.title}`, ''];
  lines.push('> Exported from HacingHub');
  lines.push(`> Conversation \`${conversation.id}\`${conversation.createdAt ? ` · created ${conversation.createdAt}` : ''}`);
  if (exported.exportedAt) lines.push(`> Exported ${exported.exportedAt}`);
  lines.push('');

  if (conversation.systemPrompt?.trim()) {
    lines.push('## System prompt', '', conversation.systemPrompt.trim(), '');
  }

  for (const message of messages) {
    const label =
      message.role === 'assistant'
        ? `Assistant${message.modelName ? ` · ${message.modelName}` : ''}`
        : message.role.charAt(0).toUpperCase() + message.role.slice(1);
    lines.push(`## ${label}`, '');
    const meta: string[] = [];
    if (message.provider) meta.push(message.provider);
    if (message.usage?.totalTokens) meta.push(`${formatNumber(message.usage.totalTokens)} tokens`);
    if (message.costUsd !== null) meta.push(formatCost(message.costUsd));
    if (message.latencyMs !== null) meta.push(formatDuration(message.latencyMs));
    if (message.createdAt) meta.push(message.createdAt);
    if (meta.length) lines.push(`_${meta.join(' · ')}_`, '');
    if (message.error) lines.push(`**Error:** ${message.error}`, '');
    lines.push(message.content.trim() || '_(empty)_', '');
  }

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function shortId(id: string): string {
  return id.length <= 12 ? id : id.slice(0, 12);
}

export function statusColor(status: string): string {
  if (['succeeded', 'completed', 'ok', 'enabled', 'ready'].includes(status)) return color.green(status);
  if (['failed', 'error', 'denied', 'cancelled', 'disabled'].includes(status)) return color.red(status);
  if (['running', 'queued', 'pending', 'waiting_approval'].includes(status)) return color.yellow(status);
  return status;
}
