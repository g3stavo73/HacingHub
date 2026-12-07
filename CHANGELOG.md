# Changelog

All notable changes to HacingHub are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [0.1.0] - 2026-12-07

Initial public release.

### Added

- Multi-chat with independent conversations, per-thread model and parameters, streaming, continuation, usage and cost.
- Model comparison with up to 12 models, measured latency and token usage, deterministic evaluation, ratings and history.
- Orchestration with sequential, parallel, coordinator, collaborative and review strategies, task timelines, budgets, retries and cancellation.
- Provider management for OpenAI, Anthropic, Gemini, mock models and external adapters, including model discovery, encrypted credentials and normalized errors.
- Customized agent graphs with roles, edges, delegation, review loops, tools, permissions, completion conditions and failure policy.
- Tool catalog with calculator, time, text statistics, JSON query, workspace file operations, HTTP fetch, web search, Python execution and data analysis.
- Approval queue, audit log, usage reporting, service health, API keys and workspace settings.
- ASP.NET Core 8 web host serving the React 19.3.1 build with SPA fallback, cache and security headers, streaming API/SSE reverse proxy and host health.
- Fastify API with SQLite WAL persistence, JWT and API-key authentication, per-user isolation and AES-256-GCM provider credential storage.
- Python FastAPI worker for evaluation, analytics and sandboxed execution.
- PHP provider gateway for external and OpenAI-compatible adapters.
- C# / .NET 8 policy engine for tool authorization, quotas and agent graph validation.

### Security

- User-owned queries are scoped by user id.
- Provider credentials are encrypted at rest and never returned by the API.
- `http_fetch` blocks private and metadata destinations by default.
- File tools are confined to per-user workspaces.
- Sensitive tool calls require explicit approval.
- The ASP.NET host adds MIME sniffing protection, frame denial, referrer and permissions policies, immutable asset caching and no-cache for the app shell.

### Verification

- TypeScript typecheck and production build.
- 21 Vitest API integration and frontend tests.
- 25 ASP.NET web host integration checks.
- 32 PHP gateway checks.
- 24 .NET policy tests.
- 7 Python worker tests.
