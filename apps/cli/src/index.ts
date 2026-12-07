#!/usr/bin/env node
import { parseArgs } from './args.js';
import { ApiClient, ApiError } from './client.js';
import { resolveRuntime } from './config.js';
import { configureOutput, line, printError, printJson } from './format.js';
import { printHelp } from './help.js';
import { VERSION } from './version.js';
import type { CommandContext } from './commands/context.js';
import {
  configCommand,
  keysCommand,
  loginCommand,
  logoutCommand,
  registerCommand,
  whoamiCommand,
} from './commands/auth.js';
import { modelsCommand, providersCommand } from './commands/providers.js';
import { chatCommand } from './commands/chat.js';
import { compareCommand } from './commands/compare.js';
import { orchestrateCommand } from './commands/orchestrate.js';
import { systemsCommand } from './commands/systems.js';
import { toolsCommand } from './commands/tools.js';
import { githubCommand } from './commands/github.js';
import {
  doctorCommand,
  servicesCommand,
  statsCommand,
  usageCommand,
} from './commands/platform.js';

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
});

const BOOLEAN_FLAGS = [
  'help',
  'version',
  'json',
  'quiet',
  'color',
  'stream',
  'wait',
  'save',
  'key',
  'password-stdin',
  'api-key-stdin',
  'body-stdin',
  'approve',
  'archived',
  'enabled',
  'disabled',
  'new',
];

const ARRAY_FLAGS = ['arg', 'header', 'agent', 'tool', 'capability'];

function shifted(ctx: CommandContext, count = 1): CommandContext {
  return { ...ctx, positionals: ctx.positionals.slice(count) };
}

async function dispatch(ctx: CommandContext): Promise<void> {
  const command = ctx.positionals[0];
  if (!command) {
    printHelp();
    return;
  }
  const sub = shifted(ctx);
  if (ctx.flags.help === true) {
    printHelp(command);
    return;
  }

  switch (command) {
    case 'help':
      printHelp(sub.positionals[0]);
      return;
    case 'version':
      if (ctx.runtime.json) printJson({ version: VERSION });
      else line(`hacinghub ${VERSION}`);
      return;
    case 'login':
      return loginCommand(sub);
    case 'register':
      return registerCommand(sub);
    case 'logout':
      return logoutCommand(sub);
    case 'whoami':
      return whoamiCommand(sub);
    case 'keys':
      return keysCommand(sub);
    case 'config':
      return configCommand(sub);
    case 'auth': {
      const action = sub.positionals[0];
      const actionCtx = shifted(sub);
      if (action === 'login') return loginCommand(actionCtx);
      if (action === 'register') return registerCommand(actionCtx);
      if (action === 'logout') return logoutCommand(actionCtx);
      if (action === 'whoami') return whoamiCommand(actionCtx);
      if (action === 'keys') return keysCommand(actionCtx);
      throw new Error(`Unknown auth action: ${action ?? '(none)'}`);
    }
    case 'models':
      return modelsCommand(sub);
    case 'providers':
      return providersCommand(sub);
    case 'chat':
      return chatCommand(sub);
    case 'compare':
    case 'comparisons':
      return compareCommand(sub);
    case 'orchestrate':
    case 'orchestration':
      return orchestrateCommand(sub);
    case 'systems':
    case 'agent-systems':
      return systemsCommand(sub);
    case 'tools':
      return toolsCommand(sub);
    case 'github':
      return githubCommand(sub);
    case 'usage':
      return usageCommand(sub);
    case 'doctor':
      return doctorCommand(ctx);
    case 'status':
    case 'services':
      return servicesCommand(ctx);
    case 'stats':
      return statsCommand(ctx);
    case 'completion':
      printCompletion(sub.positionals[0]);
      return;
    default:
      throw new Error(`Unknown command: ${command}. Run "hacinghub help" for the command list.`);
  }
}

function printCompletion(shell: string | undefined): void {
  const commands = [
    'login', 'register', 'logout', 'whoami', 'keys', 'config', 'models', 'providers',
    'chat', 'compare', 'orchestrate', 'systems', 'tools', 'github', 'usage', 'doctor',
    'status', 'stats', 'completion', 'help', 'version',
  ].join(' ');
  if (shell === 'bash' || !shell) {
    process.stdout.write(`# bash completion for hacinghub
_hacinghub_complete() {
  local cur prev
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"
  if [ "\$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=( \$(compgen -W "${commands}" -- "\$cur") )
    return 0
  fi
  case "\$prev" in
    --url|--token|--api-key|--config|--timeout|--model|--provider|--conversation|--strategy|--agents|--objective)
      COMPREPLY=( \$(compgen -f -- "\$cur") )
      return 0
      ;;
  esac
  COMPREPLY=( \$(compgen -W "--help --json --quiet --no-color --url --token --api-key --model --provider" -- "\$cur") )
}
complete -F _hacinghub_complete hacinghub
`);
    return;
  }
  if (shell === 'zsh') {
    process.stdout.write(`#compdef hacinghub
_hacinghub() {
  local -a commands
  commands=(${commands})
  _arguments '1:command:(\${commands})' '*::arg:->args'
}
compdef _hacinghub hacinghub
`);
    return;
  }
  if (shell === 'fish') {
    process.stdout.write(
      `${commands
        .split(' ')
        .map((command) => `complete -c hacinghub -f -n '__fish_use_subcommand' -a ${command}`)
        .join('\n')}\n`,
    );
    return;
  }
  throw new Error('Supported shells: bash, zsh, fish');
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2), {
    booleans: BOOLEAN_FLAGS,
    arrays: ARRAY_FLAGS,
  });
  if (parsed.flags.version === true) {
    line(`hacinghub ${VERSION}`);
    return;
  }
  if (parsed.flags.help === true && parsed.positionals.length === 0) {
    printHelp();
    return;
  }
  const runtime = resolveRuntime(parsed.flags);
  configureOutput({ json: runtime.json, quiet: runtime.quiet, color: runtime.color });
  const client = new ApiClient({
    baseUrl: runtime.url,
    ...(runtime.token ? { token: runtime.token } : {}),
    ...(runtime.apiKey ? { apiKey: runtime.apiKey } : {}),
    timeoutMs: runtime.timeoutMs,
  });
  await dispatch({ client, runtime, flags: parsed.flags, positionals: parsed.positionals });
}

main().catch((error: unknown) => {
  if (error instanceof ApiError) {
    printError(`${error.message} (HTTP ${error.status}${error.code ? `, ${error.code}` : ''})`);
    if (error.status === 401) printError('Sign in with "hacinghub login" or pass --token/--api-key.');
    if (error.details !== undefined) {
      process.stderr.write(`${JSON.stringify(error.details, null, 2)}\n`);
    }
  } else {
    printError(error instanceof Error ? error.message : String(error));
    if (process.env.HACINGHUB_DEBUG && error instanceof Error && error.stack) {
      process.stderr.write(`${error.stack}\n`);
    }
  }
  process.exitCode = 1;
});
