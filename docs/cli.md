# HacingHub CLI

`hacinghub` is the command-line client for the HacingHub API. It covers the same platform resources as the web client: accounts, providers, models, conversations, comparisons, orchestration, custom agent systems, tools and approvals, usage, service health and the GitHub App.

The CLI is a thin client. It does not call model providers directly and it does not keep a second database. Every operation goes through the authenticated Fastify API, so permissions, usage accounting and audit records are identical to the web experience.

## Install and run

```bash
npm install
npm run build -w @hacinghub/cli
npm run cli:link
hacinghub --version
```

Without linking:

```bash
npm run cli -- help
node apps/cli/dist/index.js help
```

The package requires Node.js 24 or newer.

## Sign in

```bash
hacinghub register --email you@example.com --name "Your Name"
hacinghub login --email you@example.com
hacinghub login --token "$HACINGHUB_TOKEN"
hacinghub login --api-key-stdin
hacinghub whoami
hacinghub logout
```

`login` prompts for a password without echoing it. `--api-key-stdin` reads the key from standard input so it does not appear in shell history. `--token` is available for automation but is visible to the process list on some systems.

Credentials are stored in `~/.config/hacinghub/config.json` with mode `0600`. Set `HACINGHUB_CONFIG` or pass `--config <file>` to use another file.

## Configuration

Resolution order, highest first:

1. Command flags: `--url`, `--token`, `--api-key`, `--timeout`.
2. Environment: `HACINGHUB_URL`, `HACINGHUB_TOKEN`, `HACINGHUB_API_KEY`, `HACINGHUB_TIMEOUT_MS`, `HACINGHUB_MODEL`.
3. Config file: `url`, `token`, `apiKey`, `defaultModel`, `timeoutMs`.
4. Built-in default: `http://127.0.0.1:12000`.

```bash
hacinghub config show
hacinghub config set --url https://hub.example.com --model gpt-5
hacinghub config clear
```

The client adds the `/api` prefix automatically. Health and readiness paths (`/healthz`, `/readyz`, `/metrics`) are called at the origin without the prefix.

## Global options

| Option | Purpose |
| --- | --- |
| `--url <url>` | API origin |
| `--token <token>` | Bearer session token |
| `--api-key <key>` | API key sent as `x-api-key` |
| `--config <file>` | Config file path |
| `--timeout <ms>` | Request timeout |
| `--json` | Machine-readable output |
| `--quiet` | Suppress normal output |
| `--no-color` | Disable ANSI colour |
| `-h`, `--help` | Command help |
| `-v`, `--version` | CLI version |

Errors go to standard error. A failed command exits with status `1`.

## Commands

### Providers and models

```bash
hacinghub providers list
hacinghub providers show <provider-id|slug>
hacinghub providers add --name "OpenAI" --kind openai --api-key-stdin
hacinghub providers add --name "Ollama" --kind ollama --base-url http://127.0.0.1:11434
hacinghub providers test <provider-id>
hacinghub providers discover <provider-id>
hacinghub providers delete <provider-id>
hacinghub models list
hacinghub models list --provider <provider-id> --capability tools --enabled
hacinghub models show <model-id|display-name|provider/model>
```

Provider credentials are sent to the API and encrypted there. The CLI never stores provider keys in its config file.

### Multi-chat

```bash
hacinghub chat list
hacinghub chat list --archived
hacinghub chat new --title "Release review" --model gpt-5
hacinghub chat send --new --title "Release review" --model gpt-5 "Review this plan"
hacinghub chat send --file prompt.md --system-file reviewer.md --new
hacinghub chat send --conversation <id> "Continue"
hacinghub chat send --conversation <id> --no-stream "Return a summary"
hacinghub chat show <id>
hacinghub chat archive <id>
hacinghub chat unarchive <id>
hacinghub chat delete <id>
hacinghub chat export <id> --out thread.json
hacinghub chat export <id> --format markdown --out thread.md
```

`chat send` streams by default and prints each delta. `--no-stream` waits for the complete message. `--file` reads the prompt from a file, and `--system-file` reads a system prompt; neither can be combined with the inline form. Without `--conversation`, the most recent conversation is continued; `--new` or `--title` creates a new thread. `chat export` writes the platform JSON envelope by default; `--format markdown` writes a readable transcript.

Chat turns sent through the CLI are mirrored into the conversation's per-conversation context store exactly like web chats (best-effort; see [conversation-storage.md](conversation-storage.md)). There is no CLI command to read or append to a context store directly, and no CLI for the IDE — both are web-only in 0.6.0.

### Comparison

```bash
hacinghub compare run --models gpt-5,claude-sonnet,gemini-pro "Design a retry policy"
hacinghub compare run --models mock-atlas,mock-nova --title "Latency check" --no-wait "Say hello"
hacinghub compare list
hacinghub compare show <id>
hacinghub compare delete <id>
```

The output shows measured status, latency, time to first token, tokens and cost exactly as recorded by the API. The CLI does not estimate or invent metrics. With `--no-wait`, use `compare show <id>` to follow progress.

### Orchestration

```bash
hacinghub orchestrate strategies
hacinghub orchestrate run --strategy review \
  --agents "Planner=gpt-5,Builder=claude,Reviewer=gemini" \
  --review-agent Reviewer "Produce a deployment checklist"
hacinghub orchestrate run --strategy parallel --agents "A=mock-atlas,B=mock-nova" "Compare two approaches"
hacinghub orchestrate list
hacinghub orchestrate show <id>
hacinghub orchestrate cancel <id>
hacinghub orchestrate delete <id>
```

`hacinghub orchestrate strategies` lists the strategies supported by the shared contract. `--agents` accepts comma-separated `Name=model` pairs. `--review-agent` selects the reviewer by agent name.

### Custom agent systems

```bash
hacinghub systems list
hacinghub systems show <id>
hacinghub systems create --file system.json
hacinghub systems import system.json
hacinghub systems export <id> --out system.json
hacinghub systems run <id> "Objective"
hacinghub systems run <id> --no-wait "Objective"
hacinghub systems runs <id>
hacinghub systems delete <id>
```

`systems import` accepts an export envelope (`hacinghub.agent-system/v1`) or a plain `{ name, description, config }` document. Agent keys, models, tools, permissions, edges, review settings and limits are preserved.

### Tools and approvals

```bash
hacinghub tools list
hacinghub tools list --category Development
hacinghub tools show calculator
hacinghub tools invoke calculator --arg expression="(12*3+sqrt(81))/5"
hacinghub tools invoke http_fetch --arg url=https://example.com
hacinghub tools approvals
hacinghub tools approve <approval-id>
hacinghub tools deny <approval-id> --reason "Not allowed"
```

High-sensitivity tools return `approval_required` and an approval id. The CLI prints that id; approve or deny it before invoking again. The API policy engine makes the final decision, and an agent cannot grant itself additional permissions through the CLI.

### GitHub App

```bash
hacinghub github status
hacinghub github install
hacinghub github installations
hacinghub github repos
hacinghub github repos --owner my-org
hacinghub github issues my-org/my-repo --state open --limit 20
hacinghub github pulls my-org/my-repo
hacinghub github issue my-org/my-repo 42
hacinghub github create-issue my-org/my-repo --title "Bug" --body "Details"
hacinghub github comment my-org/my-repo 42 --body "Confirmed"
```

Read operations use the platform GitHub App installation token. Write operations require `HACINGHUB_GITHUB_APP_WRITE_ENABLED=1` and an admin account (unless `HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS=1`). See [github-app.md](github-app.md).

### Platform

```bash
hacinghub usage
hacinghub usage --from 2026-12-01 --to 2026-12-31
hacinghub status
hacinghub doctor
hacinghub stats
hacinghub completion bash
```

`doctor` checks the API, authentication, polyglot services and workspace counters. `status` reads service health. Neither command turns a failed check into a success.

## Scripting

Use `--json` and a non-interactive credential:

```bash
export HACINGHUB_URL=https://hub.example.com
export HACINGHUB_API_KEY=...
hacinghub models list --json | jq -r '.[].id'
```

For API-key automation, prefer `HACINGHUB_API_KEY` or `--api-key-stdin` over `--api-key`.

## Tests

```bash
npx vitest run apps/cli/test
npx tsc -p apps/cli/tsconfig.json --noEmit
```

The CLI tests cover argument parsing, config permissions and precedence, API authentication headers, normalized API errors and chunk-split SSE parsing. End-to-end smoke runs against a live API are described in the project verification notes; they are not replaced by unit tests.
