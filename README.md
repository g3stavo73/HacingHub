# HacingHub

<img src="docs/assets/hacinghub-logo.webp" alt="HacingHub logo" width="96" height="96" />

**Connect providers. Compare models. Coordinate agents. Compose your own AI systems.**

HacingHub is a multi-model AI control room: a runnable, polyglot platform for independent conversations, side-by-side model evaluation, multi-agent orchestration, provider integration and custom agent architectures.

[![CI](https://github.com/g3stavo73/HacingHub/actions/workflows/ci.yml/badge.svg)](https://github.com/g3stavo73/HacingHub/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/g3stavo73/HacingHub?style=flat-square&display_name=release&sort=semver)](https://github.com/g3stavo73/HacingHub/releases/latest)
[![React](https://img.shields.io/badge/React-19.3.1-61DAFB?style=flat-square&logo=react&logoColor=black)](apps/web/package.json)
[![.NET](https://img.shields.io/badge/.NET-8-512BD4?style=flat-square&logo=dotnet&logoColor=white)](services/web-host/HacingHub.WebHost.csproj)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)](services/ai-worker/requirements.txt)
[![PHP](https://img.shields.io/badge/PHP-8.2%2B-777BB4?style=flat-square&logo=php&logoColor=white)](services/provider-gateway/src/Gateway.php)

[Quick start](#quick-start) · [Architecture](#architecture) · [Verification](#verification) · [Documentation](#documentation) · [Contributing](CONTRIBUTING.md)

## What is HacingHub?

Most AI products stop at a chat box. HacingHub treats models, providers, tools and agents as composable platform resources. The same runtime powers five distinct experiences:

| Experience | What it does | Highlights |
| --- | --- | --- |
| **Multi-chat** | Independent conversations with different models | Per-thread model and parameters, streaming, continuation, usage and cost, export |
| **Comparison** | One prompt, many models | Side-by-side results, measured latency and token usage, deterministic evaluation, ratings, history |
| **Orchestration** | Built-in multi-agent collaboration | Sequential, parallel, coordinator, collaborative and review strategies; per-run team board, isolated per-agent terminal sessions, timelines, budgets, retries and cancellation |
| **Providers** | Connect independent AI providers | OpenAI, Anthropic, Gemini, xAI, Mistral, DeepSeek, Groq, Qwen, Moonshot, Cohere, Perplexity, Together, Fireworks, Cerebras, OpenRouter, Hugging Face, local Ollama and OpenAI-compatible routers; API-key or account OAuth; model discovery, encrypted credentials, normalized errors |
| **Customized** | Design your own agent systems | Arbitrary agent graphs, roles, edges, delegation, tools, permissions, review loops and completion conditions |

Around those experiences: an extensible tool catalog, approval queue, audit log, usage reporting, service health, API keys, password accounts, optional GitHub sign-in and workspace settings — including appearance (pure black/white light and dark themes with custom accent colors, language and notifications). **Agent Tools** groups Skills (the tool catalog), MCP servers and **Integrations** (HTTP services, MCP servers, external agents and installed CLIs, plus the platform-managed **GitHub App** — see [docs/github-app.md](docs/github-app.md)) — the standalone Integrations page is gone; its content lives at Agent Tools → Integrations. The **agent terminal** provides real command execution in a private workspace, with a separate session per agent during a run, and the **IDE** (`/ide`) edits that same workspace in the browser. Orchestration and agent-system runs share a **team board** (`team_status` / `team_post`) so agents can see each other's status, findings and claims — see [docs/team-board.md](docs/team-board.md). The primary nav is Chat, Providers, Agent Tools and Settings; Arena, Orchestration, Agent Systems, Terminal, IDE and Usage live under **More**. The dashboard composer has a Mode picker (Chat / Compare / Collaborate) instead of separate tabs.

With no server connected, the dashboard hero composer still works as a labeled in-browser **demo** (canned replies stored in `localStorage`, no model runs, nothing sent anywhere). Real models, providers, agents and the terminal need a connected HacingHub server. There is no public hosted API: the Pages/static client runs the demo without a server and calls a self-hosted API when one is configured. The CLI is a client of that API, not a replacement for it.

## Screenshots

The screenshots from 0.5.0 (`docs/assets/overview.png`, `docs/assets/comparison.png`) were removed: they predate the 0.6.0 redesign (More menu, Mode picker, pure black/white themes) and no longer match the interface. They will be recaptured from the 0.6.0 UI and restored here; the old files are still in `docs/assets/` but are not referenced. No screenshot in this repository is presented as evidence of external provider connectivity — the deterministic mock provider is used for any future captures.

## Architecture

The browser talks to one origin. ASP.NET Core serves the React build and streams API and SSE traffic to Fastify on the same origin. Fastify owns identity, persistence and agent execution, and calls narrow polyglot services for evaluation, external adapters and policy decisions.

```mermaid
flowchart LR
  Web[React 19.3.1 client] -->|same-origin HTTP| Host[ASP.NET Core web host]
  Host -->|static files + SPA fallback| Web
  Host -->|reverse proxy /api + SSE| API[Fastify API]
  API --> DB[(SQLite WAL)]
  API -->|evaluate / sandbox| Worker[Python AI worker]
  API -->|tool + graph policy| Policy[C# policy engine]
  API -->|external adapter protocol| Gateway[PHP provider gateway]
  Gateway --> Ollama[Ollama]
  Gateway --> OpenAI[OpenAI-compatible APIs]
  API -->|direct HTTPS| OpenAI
  API -->|direct HTTPS| Anthropic[Anthropic]
  API -->|direct HTTPS| Gemini[Google Gemini]
  API -->|direct HTTPS| HF[Hugging Face router]
  API -->|local HTTPS| Ollama[Ollama]
  API -->|MCP JSON-RPC| MCP[MCP servers]
  API -->|restricted subprocess| Shell[Per-user workspace terminal]
```

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Web client | React 19.3.1, TypeScript source, Vite | Five product experiences and platform consoles |
| Command line | Node 24, TypeScript | Scriptable chat, comparison, orchestration, agent systems, tools, usage and GitHub App access |
| Desktop shell | Electron 45 | Local API process, window management and release packaging |
| Mobile client | Capacitor 9 / Android | Native shell for the standalone web client |
| Web host | ASP.NET Core 8 / Kestrel | Static delivery, SPA fallback, security and cache headers, streaming API proxy |
| API and runtime | Node 24, TypeScript, Fastify | Auth, persistence, provider adapters, chat, comparison, orchestration, integrations, terminal, tools, SSE |
| AI worker | Python 3, FastAPI | Deterministic evaluation, token analytics, sandboxed Python execution |
| Provider gateway | PHP 8, cURL | External adapter host for Ollama and OpenAI-compatible providers |
| Policy engine | C# / .NET 8 | Tool authorization, approval requirements, quotas, agent graph validation |
| Storage | SQLite (WAL) | Users, providers, models, conversations, integrations, terminal commands, runs, approvals, usage, audit log |

The API is a modular monolith. Python, PHP and .NET are separate processes with narrow HTTP contracts; they are not imported into the Node runtime. The ASP.NET host is a stateless web tier, not a second domain API. Read [docs/architecture.md](docs/architecture.md) and the [ADRs](docs/adr/) for the reasoning.

## Quick start

Prerequisites: Node.js 24+, Python 3.11+, PHP 8.2+ with cURL, and the .NET 8 SDK.

```bash
git clone https://github.com/g3stavo73/HacingHub.git
cd HacingHub
npm install

python3 -m venv services/ai-worker/.venv
services/ai-worker/.venv/bin/pip install \
  -r services/ai-worker/requirements.txt \
  -r services/ai-worker/requirements-dev.txt

npm run dev
```

`npm run dev` builds the React app, starts the ASP.NET web host and Vite, and launches the API, Python worker, PHP gateway and policy engine with prefixed logs.

| Surface | URL |
| --- | --- |
| Web app (ASP.NET Core) | http://localhost:12001 |
| Web hot reload (Vite) | http://localhost:12003 |
| Web host health | http://localhost:12001/webhost/health |
| API | http://localhost:12000 |
| Python worker | http://127.0.0.1:12100 |
| PHP gateway | http://127.0.0.1:12200 |
| C# policy engine | http://127.0.0.1:12300 |

Open the web app and register the first account; it becomes the workspace administrator. The **mock** provider works without credentials and is the fastest way to exercise every experience. Real provider calls require the matching API key, a Hugging Face account connection, or a reachable local endpoint. The agent terminal is enabled by default on Linux; set `HACINGHUB_TERMINAL_ENABLED=0` to turn it off.

## Command line

The `hacinghub` CLI exposes the same platform contracts as the web client. It is useful for scripts, remote servers, CI and agents that need a stable command surface.

```bash
npm run cli:link            # make the hacinghub command available
hacinghub login --email you@example.com
hacinghub providers list
hacinghub models list
hacinghub models show "Atlas 7B"
hacinghub chat send --new --title "Release review" --model gpt-5 "Review this plan"
hacinghub chat send --file prompt.md --system-file reviewer.md --new
hacinghub chat export <id> --format markdown --out thread.md
hacinghub compare run --models gpt-5,claude,gemini "Design a retry policy"
hacinghub orchestrate run --strategy review \
  --agents "Planner=gpt-5,Builder=claude,Reviewer=gemini" \
  --review-agent Reviewer "Produce a deployment checklist"
hacinghub tools list
hacinghub github status
```

Without linking, use `npm run cli -- <command>` or `node apps/cli/dist/index.js <command>`. Credentials live in the user config file with mode `0600`; `--json`, `--url`, `--token`, `--api-key`, `--config` and `--quiet` are available globally. Read [docs/cli.md](docs/cli.md) for the full command reference.

## Downloads

The [latest release](https://github.com/g3stavo73/HacingHub/releases/latest) publishes:

| Build | File | Notes |
| --- | --- | --- |
| Windows x64 | `HacingHub-win32-x64.zip` | Portable; bundles the API and web client |
| Linux x64 | `HacingHub-linux-x64.zip` | Portable; bundles the API and web client |
| macOS Apple silicon | `HacingHub-darwin-arm64.zip` | Unsigned |
| macOS Intel | `HacingHub-darwin-x64.zip` | Unsigned |
| Android | `HacingHub-android-0.7.0-debug.apk` | Debug-signed; sideload only |
| Web / Pages | `hacinghub-pages-0.7.0.zip` | Static client; works as a labeled in-browser demo without a server, needs a HacingHub server for real models |

The [GitHub Pages site](https://g3stavo73.github.io/HacingHub/) hosts the project overview and the same static client under `/app/`. The desktop packages start their own local server and work without external infrastructure. The Android and static web builds ask for a HacingHub server origin at sign-in; start one locally or deploy the API, then allow the client origins through `HACINGHUB_CORS_ORIGINS`.

Desktop builds are unsigned and macOS builds are not notarized. Android is debug-signed for testing rather than Play Store distribution. Verify downloads with the published `SHA256SUMS`.

Production-style web tier:

```bash
npm run build
HACINGHUB_JWT_SECRET=... HACINGHUB_ENCRYPTION_KEY=... PORT=12000 node apps/api/dist/server.js

# second terminal
ASPNETCORE_URLS=http://0.0.0.0:12001 HACINGHUB_API_ORIGIN=http://127.0.0.1:12000 npm run webhost:start
```

## Verification

```bash
./scripts/verify.sh
```

The suite runs the real components and fails on syntax-only assumptions.

| Suite | Checks |
| --- | --- |
| TypeScript | Typecheck + production build for shared, API, web and CLI |
| Vitest | 217 tests: 160 API tests including hosted provider presets, provider OAuth, Firebase, GitHub and Hugging Face AI-account sign-in, GitHub App JWT/installation-token flows, OpenAI-compatible adapters over HTTP, MCP, terminal execution, SSRF address guards and workspace symlink boundaries, agent behavior settings, per-conversation context stores and chat mirroring, project-folder chat context and IDE routes; 47 frontend tests including the client-side demo mode, API origin resolution, server-origin validation and Firebase guards; 10 CLI tests |
| ASP.NET host | 25 checks: static delivery, caching, SPA fallback, proxy bodies and headers, status propagation, SSE, health, 502 outage |
| PHP gateway | 32 checks: adapters, SSRF guard, local upstream HTTP, proxy and SSE |
| .NET policy | 24 tests: tool policy, quotas, graph validation, HTTP surface |
| Python worker | 7 tests: evaluation metrics, analytics, calculator, sandbox behavior |

## Configuration

Copy [.env.example](.env.example) for local overrides. Development generates `data/secrets.json` on first run; production requires explicit secrets.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `12000` | Fastify API port |
| `HACINGHUB_DATA_DIR` | `./data` | SQLite database, secrets and per-user workspaces |
| `HACINGHUB_JWT_SECRET` | generated | Bearer-token signing key; required in production |
| `HACINGHUB_ENCRYPTION_KEY` | generated | Base64 32-byte key for provider credentials; required in production |
| `HACINGHUB_AI_WORKER_URL` | `http://127.0.0.1:12100` | Python evaluation worker |
| `HACINGHUB_POLICY_ENGINE_URL` | `http://127.0.0.1:12300` | C# policy engine; set `disabled` for the TypeScript baseline only |
| `HACINGHUB_CORS_ORIGINS` | localhost:12001 | Comma-separated allowed web origins |
| `ASPNETCORE_URLS` | `http://0.0.0.0:12001` | ASP.NET web host bind address |
| `HACINGHUB_API_ORIGIN` | `http://127.0.0.1:12000` | Fastify origin used by the ASP.NET proxy |
| `HACINGHUB_WEB_ROOT` | resolved `apps/web/dist` | Built React directory; startup fails without `index.html` |
| `HACINGHUB_GITHUB_APP_ID` | unset | GitHub App id; enables installation-token access |
| `HACINGHUB_GITHUB_APP_PRIVATE_KEY` / `_PATH` | unset | App private key (PEM, base64 PEM, or file path) |
| `HACINGHUB_GITHUB_APP_SLUG` | `hacinghub` | App slug used for the install URL |
| `HACINGHUB_GITHUB_APP_INSTALLATION_ID` | auto-discovered | Pin one installation instead of listing them |
| `HACINGHUB_GITHUB_APP_WRITE_ENABLED` | `0` | Allow issue creation and comments |
| `HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS` | `0` | Let non-admin users use the app installation |
| `HACINGHUB_HF_CLIENT_ID` | unset | Enables the Hugging Face provider account connection |
| `HACINGHUB_HF_CLIENT_SECRET` | unset | Hugging Face OAuth client secret |
| `HACINGHUB_HF_CALLBACK_URL` | derived from public URL | Hugging Face OAuth callback |
| `HACINGHUB_HF_SCOPES` | `openid profile email inference-api` | Hugging Face OAuth scopes |
| `HACINGHUB_TERMINAL_ENABLED` | `1` | Enable agent terminal execution |
| `HACINGHUB_TERMINAL_TIMEOUT_MS` | `20000` | Per-command timeout, max 120000 |
| `HACINGHUB_TERMINAL_MAX_OUTPUT_BYTES` | `200000` | Captured output cap, max 1000000 |
| `POLICY_TOKEN` / `GATEWAY_TOKEN` | empty | Optional shared secrets for policy and gateway calls |

Provider credentials are AES-256-GCM encrypted at rest and never returned by the API.

## Repository layout

```text
apps/api/                   Fastify API, provider adapters, engines, tools, persistence
apps/cli/                   hacinghub command-line client
apps/web/                   React 19.3.1 application and design system
packages/shared/            Shared TypeScript contracts and validation schemas
services/web-host/          ASP.NET Core static host and streaming API proxy
services/ai-worker/         Python evaluation, analytics and sandbox worker
services/provider-gateway/  PHP external-adapter host and integration tests
services/policy-engine/     C# tool policy and agent graph validation
docs/                       Architecture, security, operations, providers and ADRs
scripts/                    Development stack and verification entrypoints
```

## Security

Authentication uses signed bearer tokens, hashed API keys, optional GitHub sign-in with a verified email, Firebase social sign-in (Google, Microsoft, GitHub) for project `hacinghub`, and Hugging Face AI-account sign-in with OAuth 2.0 + PKCE. The frontend exchanges a verified Firebase ID token at `POST /api/auth/firebase`, or a one-time Hugging Face code at `POST /api/auth/huggingface/exchange`, for the same HacingHub session. Every resource query is scoped by user id. Provider and integration credentials are encrypted with the instance key. Tool calls are authorized by the .NET policy engine, sensitive tools require explicit approval, `http_fetch` blocks private networks by default, and file tools are confined to a per-user workspace. The GitHub App is admin-only by default, writes are disabled until explicitly enabled, and installation tokens never leave the API process. The agent terminal uses a restricted subprocess with a minimal environment, resource limits, blocked privileged operations and full command history. The ASP.NET web host adds frame denial, MIME sniffing protection, referrer and permissions policies, immutable caching for hashed assets and no-cache for the shell.

Read [docs/authentication.md](docs/authentication.md) for password, API-key and GitHub sign-in details, [docs/github-app.md](docs/github-app.md) for installation-token access, and [docs/security.md](docs/security.md) for the threat model and known gaps. Report vulnerabilities according to [SECURITY.md](SECURITY.md).

## Project status and limits

- Real OpenAI, Anthropic, Gemini and hosted OpenAI-compatible calls are implemented but require user-supplied credentials. Automated tests exercise the mock provider and OpenAI-compatible adapters against local mock upstreams; they do not prove external provider connectivity.
- `web_search` requires a Tavily key or a SearXNG endpoint. Without configuration it reports that search is unavailable rather than inventing results.
- `python_exec` and `terminal_exec` are best-effort local subprocess sandboxes with resource and output limits. They are not a container or VM boundary. The terminal is a denylist and workspace boundary, not a hardened multi-tenant sandbox.
- Storage is single-node SQLite. Long-running orchestration and agent runs execute inside the API process; there is no external job queue yet.
- The ASP.NET Core host is the web tier and reverse proxy. Fastify remains the domain API.
- The HacingHub GitHub App exists at https://github.com/apps/hacinghub (App ID `6101774`, slug `hacinghub`) and is installed on `@g3stavo73` (installation `190117065`, all repositories) with Contents, Issues and Pull requests read/write and Metadata read-only. **No private key exists yet**, so the API reports the App as "not configured" until a key is generated in the App settings and set on the server (`HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH`); the Agent Tools → Integrations section shows the App card with a **Test connection** button (`POST /api/github/test`), which cannot run without a connected server. No live GitHub App call is claimed until then.
- With no server connected, the dashboard composer runs a labeled in-browser demo: canned replies, no model, no code execution, and the thread lives only in that browser's `localStorage`. Real models, providers, agents and the terminal need a connected server.
- Each conversation has its own local SQLite context store(s) under the server data dir, 1,000,000 estimated tokens per file (characters / 4, an estimate, not a tokenizer count) with automatic rollover to a new file. Chat turns are mirrored into the store best-effort. There is no hosted sync or backup — copy the data dir — and store files are not encrypted per user on disk.
- The IDE edits text files up to 1 MB in the per-user workspace. It has no syntax highlighting, IntelliSense, cross-file search or terminal; agents can only write through the approval-gated `file_write` tool, never through the IDE endpoints.
- Agent behavior settings (team instructions, terminal thinking loop) are prompt instructions injected into the agent system prompt. They steer the model; they cannot force it to reason, and there is no runtime enforcement — the run transcript is the only way to check compliance.
- The stack is verified on Linux. macOS and Windows are not verified.

## Documentation

| Document | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | Component boundaries, request flow and data ownership |
| [Security](docs/security.md) | Threat model, tool controls and network hardening |
| [Operations](docs/operations.md) | Run modes, health, backup, scaling and incident checklist |
| [Providers](docs/providers.md) | Provider setup, auth methods and normalization rules |
| [Integrations](docs/integrations.md) | HTTP, MCP, CLI and agent integration contracts |
| [Agent behavior](docs/agent-behavior.md) | Team instructions and terminal thinking loop settings |
| [Team board](docs/team-board.md) | Shared per-run collaboration board and per-agent terminal isolation |
| [Conversation storage](docs/conversation-storage.md) | Per-conversation SQLite context stores, token limit and rollover |
| [IDE](docs/ide.md) | In-app editor for the agent workspace |
| [Agent terminal](docs/terminal.md) | Execution boundaries, limits and API |
| [CLI](docs/cli.md) | Command reference, configuration and scripting |
| [GitHub App](docs/github-app.md) | App installation, credentials, API and agent tools |
| [Adapter protocol](docs/adapter-protocol.md) | External provider adapter contract |
| [ADRs](docs/adr/) | Architectural decisions and trade-offs |
| [Changelog](CHANGELOG.md) | Release history |
| [Contributing](CONTRIBUTING.md) | Local workflow, tests and pull request expectations |

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), run `./scripts/verify.sh` before opening a pull request, and keep security-sensitive changes aligned with [docs/security.md](docs/security.md). This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
