export type FlagValue = string | boolean | string[];

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, FlagValue>;
}

export interface ParseOptions {
  booleans?: Iterable<string>;
  arrays?: Iterable<string>;
}

const SHORT_ALIASES: Record<string, string> = {
  h: 'help',
  v: 'version',
  j: 'json',
  q: 'quiet',
  m: 'model',
  t: 'token',
};

export function parseArgs(argv: string[], options: ParseOptions = {}): ParsedArgs {
  const booleans = new Set(options.booleans ?? []);
  const arrays = new Set(options.arrays ?? []);
  const positionals: string[] = [];
  const flags: Record<string, FlagValue> = {};

  const assign = (name: string, value: FlagValue): void => {
    if (arrays.has(name)) {
      const current = flags[name];
      if (Array.isArray(current)) current.push(String(value));
      else flags[name] = [String(value)];
      return;
    }
    flags[name] = value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const body = arg.slice(2);
      const equals = body.indexOf('=');
      let name = equals >= 0 ? body.slice(0, equals) : body;
      const inline = equals >= 0 ? body.slice(equals + 1) : undefined;
      if (name.startsWith('no-') && inline === undefined) {
        name = name.slice(3);
        assign(name, false);
        continue;
      }
      if (inline !== undefined) {
        assign(name, inline);
        continue;
      }
      if (booleans.has(name)) {
        assign(name, true);
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        assign(name, next);
        i += 1;
        continue;
      }
      assign(name, true);
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      const short = arg.slice(1);
      const name = SHORT_ALIASES[short] ?? short;
      if (booleans.has(name)) {
        assign(name, true);
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        assign(name, next);
        i += 1;
        continue;
      }
      assign(name, true);
      continue;
    }
    positionals.push(arg);
  }
  return { positionals, flags };
}

export function flagString(flags: Record<string, FlagValue>, name: string): string | undefined {
  const value = flags[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[value.length - 1];
  return undefined;
}

export function flagBool(flags: Record<string, FlagValue>, name: string): boolean {
  const value = flags[name];
  return value === true || value === 'true' || value === '1';
}

export function flagFalse(flags: Record<string, FlagValue>, name: string): boolean {
  return flags[name] === false;
}

export function flagNumber(
  flags: Record<string, FlagValue>,
  name: string,
): number | undefined {
  const raw = flagString(flags, name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`--${name} must be a number`);
  return value;
}

export function flagList(flags: Record<string, FlagValue>, name: string): string[] {
  const value = flags[name];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function requireFlag(
  flags: Record<string, FlagValue>,
  name: string,
  label = `--${name}`,
): string {
  const value = flagString(flags, name);
  if (!value) throw new Error(`${label} is required`);
  return value;
}

export function parseKeyValuePairs(values: string[], label: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of values) {
    const equals = item.indexOf('=');
    if (equals <= 0) throw new Error(`${label} expects key=value, received ${JSON.stringify(item)}`);
    result[item.slice(0, equals)] = item.slice(equals + 1);
  }
  return result;
}
