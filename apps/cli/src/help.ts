import { color, line } from './format.js';
import { VERSION } from './version.js';

const COMMANDS: Array<[string, string]> = [
  ['login', 'Sign in with email/password or an API key'],
  ['register', 'Create an account and save the session'],
  ['logout', 'Remove saved credentials'],
  ['whoami', 'Show the current account'],
  ['keys', 'List, create or revoke API keys'],
  ['config', 'Show or change the CLI server and default model'],
  ['models', 'List registered models'],
  ['providers', 'Add, test, discover and inspect providers'],
  ['chat', 'Create conversations, send prompts and stream replies'],
  ['compare', 'Run one prompt across several models and compare measured results'],
  ['orchestrate', 'Run a multi-agent orchestration with a collaboration strategy'],
  ['systems', 'Run and manage custom agent systems'],
  ['tools', 'List, invoke and approve agent tools'],
  ['github', 'Use the HacingHub GitHub App for repositories, issues and pulls'],
  ['usage', 'Show usage, cost and token records'],
  ['doctor', 'Check API, auth, services and workspace state'],
  ['status', 'Show service health'],
  ['stats', 'Show workspace counters'],
  ['completion', 'Print bash, zsh or fish completion'],
  ['help', 'Show this help'],
  ['version', 'Show the CLI version'],
];

const TOPICS: Record<string, string[]> = {
  login: [
    'hacinghub login --email you@example.com',
    'hacinghub login --api-key-stdin < key.txt',
    'hacinghub login --email you@example.com --password-stdin < password.txt',
    'hacinghub login --url https://hub.example.com --email you@example.com',
  ],
  providers: [
    'hacinghub providers list',
    'hacinghub providers add --name OpenAI --kind openai --api-key-stdin < key.txt',
    'hacinghub providers add --name Local --kind ollama --no-key',
    'hacinghub providers discover OpenAI',
    'hacinghub providers add-model OpenAI --model-id gpt-5 --name "GPT-5" --context 400000 --max-output 128000',
    'hacinghub providers test OpenAI',
  ],
  chat: [
    'hacinghub chat new --title "Architecture review" --model gpt-5',
    'hacinghub chat send "Summarize the trade-offs of SQLite and Postgres"',
    'hacinghub chat send --file prompt.md --system-file reviewer.md --new',
    'hacinghub chat send --conversation "Architecture review" --model claude "Continue"',
    'hacinghub chat send --no-stream "Return the result without streaming"',
    'hacinghub chat list',
    'hacinghub chat show "Architecture review"',
    'hacinghub chat export "Architecture review" --format markdown --out thread.md',
  ],
  models: [
    'hacinghub models list',
    'hacinghub models list --provider OpenAI --capability tools --enabled',
    'hacinghub models show "Atlas 7B"',
    'hacinghub models show Mock-Lab/atlas-7b',
  ],
  compare: [
    'hacinghub compare run --models gpt-5,claude,gemini "Design a retry policy"',
    'hacinghub compare run --models gpt-5,claude --system "Be concise" --temperature 0.2 "Explain WAL"',
    'hacinghub compare list',
    'hacinghub compare show cmp_...',
    'hacinghub compare rate cmp_... rsp_... 5',
  ],
  orchestrate: [
    'hacinghub orchestrate strategies',
    'hacinghub orchestrate run --strategy review --agents "Planner=gpt-5,Builder=claude,Reviewer=gemini" --review-agent Reviewer "Design and review a migration plan"',
    'hacinghub orchestrate run --strategy parallel --agents gpt-5,claude,gemini --tools web_search,calculator "Research three options"',
    'hacinghub orchestrate list',
    'hacinghub orchestrate show orc_...',
  ],
  systems: [
    'hacinghub systems list',
    'hacinghub systems import team.json',
    'hacinghub systems create team.json',
    'hacinghub systems run ags_... "Produce a decision memo"',
    'hacinghub systems export ags_... --out team.json',
  ],
  tools: [
    'hacinghub tools list',
    'hacinghub tools invoke calculator --arg expression="(12*3+sqrt(81))/5"',
    'hacinghub tools invoke github_read --args \'{"action":"repos"}\'',
    'hacinghub tools approvals',
    'hacinghub tools approve apr_...',
  ],
  github: [
    'hacinghub github status',
    'hacinghub github install',
    'hacinghub github installations',
    'hacinghub github repos',
    'hacinghub github issues g3stavo73/HacingHub --state open',
    'hacinghub github pulls g3stavo73/HacingHub',
    'hacinghub github create-issue g3stavo73/HacingHub --title "Bug" --body "Details"',
  ],
  usage: [
    'hacinghub usage',
    'hacinghub usage timeseries --bucket day',
    'hacinghub usage records --limit 20',
  ],
};

export function printHelp(topic?: string): void {
  line(`${color.bold('hacinghub')} ${color.dim(VERSION)} — command line for HacingHub`);
  line();
  if (topic && TOPICS[topic]) {
    line(color.bold(`Examples: ${topic}`));
    for (const example of TOPICS[topic]!) line(`  ${example}`);
    line();
  }
  line(color.bold('Usage'));
  line('  hacinghub <command> [action] [options]');
  line();
  line(color.bold('Commands'));
  for (const [name, description] of COMMANDS) {
    line(`  ${name.padEnd(14)} ${description}`);
  }
  line();
  line(color.bold('Global options'));
  line('  --url <url>           API origin (default http://127.0.0.1:12000)');
  line('  --token <token>       Bearer session token');
  line('  --api-key <key>       API key (x-api-key)');
  line('  --config <file>       Config file path');
  line('  --timeout <ms>        Request timeout');
  line('  --json                Print machine-readable JSON');
  line('  --quiet               Suppress normal output');
  line('  --no-color            Disable ANSI colour');
  line('  -h, --help            Show help');
  line('  -v, --version         Show version');
  line();
  line(color.dim('Environment: HACINGHUB_URL, HACINGHUB_TOKEN, HACINGHUB_API_KEY, HACINGHUB_CONFIG, NO_COLOR'));
  line(color.dim('Credentials are stored in the user config file with mode 0600.'));
  line();
  line(color.dim('Run "hacinghub help <command>" for examples.'));
}
