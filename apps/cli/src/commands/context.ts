import type { FlagValue } from '../args.js';
import type { ApiClient } from '../client.js';
import type { RuntimeConfig } from '../config.js';

export interface CommandContext {
  client: ApiClient;
  runtime: RuntimeConfig;
  flags: Record<string, FlagValue>;
  positionals: string[];
}
