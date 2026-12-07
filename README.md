# HacingHub

**Connect providers. Compare models. Coordinate agents. Compose your own AI systems.**

HacingHub is a multi-model AI control room: a runnable, polyglot platform for independent conversations, side-by-side model evaluation, multi-agent orchestration, provider integration and custom agent architectures.

[![CI](https://github.com/g3stavo73/HacingHub/actions/workflows/ci.yml/badge.svg)](https://github.com/g3stavo73/HacingHub/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/g3stavo73/HacingHub?style=flat-square&display_name=release&sort=semver)](https://github.com/g3stavo73/HacingHub/releases/latest)
[![React](https://img.shields.io/badge/React-19.3.1-61DAFB?style=flat-square&logo=react&logoColor=black)](apps/web/package.json)
[![.NET](https://img.shields.io/badge/.NET-8-512BD4?style=flat-square&logo=dotnet&logoColor=white)](services/web-host/HacingHub.WebHost.csproj)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)](services/ai-worker/requirements.txt)
[![PHP](https://img.shields.io/badge/PHP-8.2%2B-777BB4?style=flat-square&logo=php&logoColor=white)](services/provider-gateway/src/Gateway.php)

[Quick start](#quick-start) · [Architecture](#architecture) · [Screenshots](#screenshots) · [Verification](#verification) · [Documentation](#documentation) · [Contributing](CONTRIBUTING.md)

![HacingHub comparison workspace showing three models answering the same prompt](docs/assets/comparison.png)

## What is HacingHub?

Most AI products stop at a chat box. HacingHub treats models, providers, tools and agents as composable platform resources. The same runtime powers five distinct experiences:

| Experience | What it does | Highlights |
| --- | --- | --- |
| **Multi-chat** | Independent conversations with different models | Per-thread model and parameters, streaming, continuation, usage and cost, export |
| **Comparison** | One prompt, many models | Side-by-side results, measured latency and token usage, deterministic evaluation, ratings, history |
| **Orchestration** | Built-in multi-agent collaboration | Sequential, parallel, coordinator, collaborative and review strategies; timelines, budgets, retries and cancellation |
| **Providers** | Connect independent AI providers | OpenAI, Anthropic, Gemini, Ollama-compatible and external adapters; model discovery, encrypted credentials, normalized errors |
| **Customized** | Design your own agent systems | Arbitrary agent graphs, roles, edges, delegation, tools, permissions, review loops and completion conditions |

Around those experiences: an extensible tool catalog, approval queue, audit log, usage reporting, service health, API keys and workspace settings.

## Screenshots

| Control room | Model comparison |
| --- | --- |
| ![HacingHub overview](docs/assets/overview.png) | ![HacingHub comparison](docs/assets/comparison.png) |

The screenshots use the deterministic mock provider. They are not presented as evidence of external provider connectivity.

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
```

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Web client | React 19.3.1, TypeScript source, Vite | Five product experiences and platform consoles |
| Desktop shell | Electron 45 | Local API process, window management and release packaging |
| Mobile client | Capacitor 9 / Android | Native shell for the standalone web client |
| Web host | ASP.NET Core 8 / Kestrel | Static delivery, SPA fallback, security and cache headers, streaming API proxy |
| API and runtime | Node 24, TypeScript, Fastify | Auth, persistence, provider adapters, chat, comparison, orchestration, tools, SSE |
| AI worker | Python 3, FastAPI | Deterministic evaluation, token analytics, sandboxed Python execution |
| Provider gateway | PHP 8, cURL | External adapter host for Ollama and OpenAI-compatible providers |
| Policy engine | C# / .NET 8 | Tool authorization, approval requirements, quotas, agent graph validation |
| Storage | SQLite (WAL) | Users, providers, models, conversations, runs, approvals, usage, audit log |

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

Open the web app and register the first account; it becomes the workspace administrator. The **mock** provider works without credentials and is the fastest way to exercise every experience. Real provider calls require the matching API key.

## Downloads

The [latest release](https://github.com/g3stavo73/HacingHub/releases/latest) publishes:

| Build | File | Notes |
| --- | --- | --- |
| Windows x64 | `HacingHub-win32-x64.zip` | Portable; bundles the API and web client |
| Linux x64 | `HacingHub-linux-x64.zip` | Portable; bundles the API and web client |
| macOS Apple silicon | `HacingHub-darwin-arm64.zip` | Unsigned |
| macOS Intel | `HacingHub-darwin-x64.zip` | Unsigned |
| Android | `HacingHub-android-0.2.0-debug.apk` | Debug-signed; sideload only |
| Web / Pages | `hacinghub-pages-0.2.0.zip` | Static client; connect to a HacingHub server |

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
| TypeScript | Typecheck + production build for shared, API and web |
| Vitest | 25 API integration and frontend unit tests |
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
| `POLICY_TOKEN` / `GATEWAY_TOKEN` | empty | Optional shared secrets for policy and gateway calls |

Provider credentials are AES-256-GCM encrypted at rest and never returned by the API.

## Repository layout

```text
apps/api/                   Fastify API, provider adapters, engines, tools, persistence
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

Authentication uses signed bearer tokens and hashed API keys. Every resource query is scoped by user id. Social sign-in (Google, Microsoft, GitHub) goes through Firebase Authentication for project `hacinghub`: the frontend exchanges a verified Firebase ID token at `POST /api/auth/firebase` for the same HacingHub session. Provider credentials are encrypted with the instance key. Tool calls are authorized by the .NET policy engine, sensitive tools require explicit approval, `http_fetch` blocks private networks by default, and file tools are confined to a per-user workspace. The ASP.NET web host adds frame denial, MIME sniffing protection, referrer and permissions policies, immutable caching for hashed assets and no-cache for the shell.

Read [docs/security.md](docs/security.md) for the threat model and known gaps. Report vulnerabilities according to [SECURITY.md](SECURITY.md).

## Project status and limits

- Real OpenAI, Anthropic and Gemini calls are implemented but require user-supplied credentials. Automated tests exercise the mock provider and the PHP external-adapter path against a local mock upstream; they do not prove external provider connectivity.
- `web_search` requires a Tavily key or a SearXNG endpoint. Without configuration it reports that search is unavailable rather than inventing results.
- `python_exec` is a best-effort local subprocess sandbox with resource and output limits. It is not a container or VM boundary.
- Storage is single-node SQLite. Long-running orchestration and agent runs execute inside the API process; there is no external job queue yet.
- The ASP.NET Core host is the web tier and reverse proxy. Fastify remains the domain API.
- The stack is verified on Linux. macOS and Windows are not verified.

## Documentation

| Document | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | Component boundaries, request flow and data ownership |
| [Security](docs/security.md) | Threat model, tool controls and network hardening |
| [Operations](docs/operations.md) | Run modes, health, backup, scaling and incident checklist |
| [Providers](docs/providers.md) | Provider setup and normalization rules |
| [Adapter protocol](docs/adapter-protocol.md) | External provider adapter contract |
| [ADRs](docs/adr/) | Architectural decisions and trade-offs |
| [Changelog](CHANGELOG.md) | Release history |
| [Contributing](CONTRIBUTING.md) | Local workflow, tests and pull request expectations |

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), run `./scripts/verify.sh` before opening a pull request, and keep security-sensitive changes aligned with [docs/security.md](docs/security.md). This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
