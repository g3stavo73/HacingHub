# Changelog

All notable changes to HacingHub are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [Unreleased]

### Added

- Optional GitHub sign-in using a GitHub App's OAuth credentials. The flow supports account creation from a verified GitHub email, explicit linking from Settings, hashed one-time state and exchange codes, allowed redirect origins, and a browser-bound exchange that blocks login CSRF.
- `GET /api/auth/providers` lets clients show only the sign-in methods the server actually supports.
- Settings can disconnect GitHub from accounts that also use a password. OAuth-only accounts cannot disconnect their only sign-in method.

### Security

- GitHub access tokens are exchanged and discarded server-side. GitHub identities are stored as id, login and avatar URL only.
- A GitHub email that already belongs to a password account is never merged automatically; the user signs in with the password and connects GitHub explicitly.

## [0.2.0] - 2026-12-07

Packaged applications and a public web surface.

### Added

- Electron desktop packages for Windows x64, Linux x64, macOS Apple silicon and macOS Intel. Each package bundles the Fastify API and React client with a local SQLite database.
- Capacitor Android application that loads the HacingHub client and connects to a server chosen on the sign-in screen.
- Standalone web build with a configurable API origin, used by the Android app and the GitHub Pages deployment.
- GitHub Pages landing page and deployable web client under `/app/`.
- `v0.2.0` release assets: desktop zips, Android APK, Pages bundle and SHA-256 checksums.
- Brand icon and Android launcher/splash resources.

### Changed

- Version metadata across the API, web client, Python worker, PHP gateway and .NET policy engine now reports `0.2.0`.
- The web build accepts `VITE_BASE` for subpath hosting and uses hash routing in standalone builds.
- All four SSE routes share one helper that carries CORS headers onto hijacked responses, so remote static and mobile clients can stream chat, comparison, orchestration and agent runs.

### Fixed

- Server-sent events failed from a different origin because `reply.hijack()` bypassed Fastify's CORS headers. The response now copies `access-control-*` and `vary` onto the raw response. A regression test asserts the header on a cross-origin chat stream.

### Notes

- Desktop packages are unsigned. Android is debug-signed and intended for sideloading, not Play Store distribution.
- The Android and static web clients need a reachable HacingHub server. Configure `HACINGHUB_CORS_ORIGINS` on that server for the Pages and Android origins.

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
