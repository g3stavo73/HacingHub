# HacingHub

HacingHub is a multi-model AI control room. It connects providers, runs independent conversations, compares models on the same prompt, orchestrates multi-agent work, and lets users compose their own agent graphs.

It is a runnable polyglot monorepo, not a single chatbot wrapper:

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Web client | React 19.3.1, TypeScript source → JavaScript bundle, Vite | Five product experiences, provider/tool/usage/settings consoles |
| Web host | ASP.NET Core 8 (Kestrel) | Serves the built React app, SPA fallback, security headers, `/api` + SSE reverse proxy |
| API and runtime | Node 22, TypeScript, Fastify | Auth, persistence, provider gateway, chat, comparison, orchestration, tools, SSE |
| AI worker | Python 3, FastAPI | Deterministic evaluation, token analytics, sandboxed Python execution |
| Provider gateway | PHP 8, cURL | Ollama and OpenAI-compatible adapter host for external provider processes |
| Policy engine | C# / .NET 8 | Tool authorization, approval requirements, quotas, agent graph validation |
| Storage | SQLite (WAL) | Users, providers, models, conversations, runs, approvals, usage, audit log |

## Product experiences

- **Multi-chat** — independent conversations, per-thread model and parameters, streaming, continuation, usage and cost, export.
- **Comparison** — one prompt to up to 12 models, side-by-side results, measured latency/tokens/cost, ratings, history, deterministic Python evaluation.
- **Orchestration** — sequential, parallel, coordinator, collaborative and review strategies; task/message/event timelines; retries, budgets and cancellation.
- **Providers** — register OpenAI, Anthropic, Gemini, mock or external adapters; discover/register models; encrypted credentials; health checks; normalized streaming and errors.
- **Customized** — arbitrary agent graphs with identities, edges, tools, permissions, review rounds, failure policy and completion conditions; save, duplicate, export/import and run.

Around those experiences: a tool catalog (calculator, time, text statistics, JSON query, workspace file read/write/search, HTTP fetch, Python execution, data analysis, web search), approval queue, audit log, usage/cost reporting, service health, API keys and workspace settings.

## Architecture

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
```

The API is a modular monolith. Python, PHP and .NET are separate processes with narrow HTTP contracts; they are not imported into the Node runtime. The browser only talks to the ASP.NET Core web host: it serves the built React bundle and proxies API, SSE, health and metrics traffic to Fastify on the same origin. Vite remains available for hot-reload development. See [docs/architecture.md](docs/architecture.md) and the [ADRs](docs/adr/).

## Quick start

Prerequisites: Node.js 22+, Python 3.11+, PHP 8.2+ with cURL, and .NET 8 SDK.

```bash
npm install
python3 -m venv services/ai-worker/.venv
services/ai-worker/.venv/bin/pip install -r services/ai-worker/requirements.txt -r services/ai-worker/requirements-dev.txt
npm run dev
```

`npm run dev` starts the whole stack and prefixes logs by service:

| Service | URL |
| --- | --- |
| Web (ASP.NET Core, built React app) | http://localhost:12001 |
| Web hot-reload (Vite, proxies `/api`) | http://localhost:12003 |
| API | http://localhost:12000 |
| ASP.NET web host health | http://localhost:12001/webhost/health |
| Python worker | http://127.0.0.1:12100 |
| PHP gateway | http://127.0.0.1:12200 |
| C# policy engine | http://127.0.0.1:12300 |

Open the web app, register the first account (it becomes `admin`), and connect a provider. The **mock** provider works without credentials and is the fastest way to exercise chat, comparison, orchestration and custom systems. Real provider calls require the matching API key.

## Verification

```bash
./scripts/verify.sh
```

The script runs TypeScript typechecking, the production build, Vitest (API integration + frontend units), ASP.NET host integration checks, PHP adapter checks, .NET policy tests and Python worker tests. Current suites:

- 21 Vitest tests: auth/isolation/API keys, chat + SSE, comparison, orchestration, custom graph + review round, tools + approvals, usage, settings, frontend formatting.
- 25 ASP.NET host checks: static delivery, asset caching, SPA fallback, API body/header forwarding, status propagation, SSE proxying, health, 502 on API outage.
- 32 PHP checks: unit adapters, SSRF guard, real HTTP against a local mock upstream, gateway proxy and SSE.
- 24 .NET tests: tool policy, quotas, graph validation, HTTP surface.
- 7 Python tests: evaluation metrics, analytics, calculator, sandbox behavior.

## Configuration

Copy [.env.example](.env.example) if you need overrides. The API reads environment variables; the development server generates `data/secrets.json` on first run.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `12000` | API port |
| `HACINGHUB_DATA_DIR` | `./data` | SQLite database, secrets, workspaces |
| `HACINGHUB_JWT_SECRET` | generated | Bearer-token signing key (required in production) |
| `HACINGHUB_ENCRYPTION_KEY` | generated | Base64 32-byte key for provider credentials (required in production) |
| `HACINGHUB_AI_WORKER_URL` | `http://127.0.0.1:12100` | Python worker |
| `HACINGHUB_POLICY_ENGINE_URL` | `http://127.0.0.1:12300` | C# policy engine; set `disabled` to use the TypeScript baseline only |
| `HACINGHUB_CORS_ORIGINS` | localhost:12001 | Comma-separated allowed origins |
| `ASPNETCORE_URLS` | `http://0.0.0.0:12001` | ASP.NET web host bind address |
| `HACINGHUB_API_ORIGIN` | `http://127.0.0.1:12000` | Fastify origin the ASP.NET host proxies to |
| `HACINGHUB_WEB_ROOT` | resolved `apps/web/dist` | Built React directory; startup fails if `index.html` is missing |
| `POLICY_TOKEN` / `GATEWAY_TOKEN` | empty | Optional shared secrets for policy/gateway calls |

Production requires both secrets to be supplied explicitly. Provider credentials are encrypted at rest and never returned by the API.

## Repository layout

```text
apps/api/          Fastify API, provider adapters, engines, tools, persistence
apps/web/          React 19.3.1 application and design system
packages/shared/   Shared TypeScript contracts and validation schemas
services/web-host/          ASP.NET Core static host, SPA fallback and API reverse proxy
services/ai-worker/        Python evaluation/analytics/sandbox service
services/provider-gateway/ PHP adapter host and integration tests
services/policy-engine/    C# tool policy and graph validation service
docs/              Architecture, security, providers, operations and ADRs
scripts/           Development stack and verification entrypoints
```

## Honest limits

- Real OpenAI, Anthropic and Gemini calls are implemented but require user-supplied credentials and were not exercised in this repository's automated tests. The mock provider and the PHP external-adapter path (against a local mock upstream) are exercised end-to-end.
- `web_search` requires a Tavily key or a SearXNG URL in Settings; without one it reports that search is unavailable rather than inventing results.
- `python_exec` is a best-effort local subprocess sandbox with resource and output limits. It is not a container or VM boundary. Do not treat it as hostile-code isolation.
- Storage is single-node SQLite. There is no job queue or horizontal worker coordination; long runs execute inside the API process.
- The ASP.NET Core host is a reverse proxy, not a duplicate of the Fastify domain API. Fastify still owns authentication, persistence and agent execution.
- The stack is verified on Linux. macOS and Windows are not verified.
- Metrics shown in the UI come from recorded provider responses or the deterministic mock; the UI marks estimated token counts instead of presenting them as vendor-reported.

## Security

Authentication uses signed bearer tokens and hashed API keys. Every resource query is scoped by user id. Provider credentials are AES-encrypted with the instance key. Tool calls are authorized by the .NET policy engine (or the TypeScript baseline when it is disabled), sensitive tools require explicit approval, `http_fetch` blocks private networks by default, and file tools are confined to a per-user workspace. The ASP.NET Core web host adds `nosniff`, frame denial, referrer and permissions policies, immutable caching for hashed assets, and no-cache for the app shell.

Read [docs/security.md](docs/security.md) for the threat model and known gaps.

## License

Apache-2.0. See [LICENSE](LICENSE).
