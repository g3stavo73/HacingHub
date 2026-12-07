# Changelog

All notable changes to HacingHub are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [Unreleased]

## [0.4.0] - 2026-12-07

AI account sign-in: HacingHub can now authenticate a user by logging in to an AI provider account and, in the same flow, connect that account as a usable provider.

### Added

- Hugging Face AI-account sign-in on the login page, using OAuth 2.0 with PKCE, single-use state, a browser-bound one-time exchange code and a verified email.
- Public `POST /api/auth/huggingface/start`, `GET /api/auth/huggingface/callback` and `POST /api/auth/huggingface/exchange` routes. Successful sign-in creates or links the local user in `oauth_identities` and returns the normal HacingHub session.
- The sign-in flow stores the encrypted Hugging Face access and refresh tokens and connects a Hugging Face provider automatically, so the AI account is immediately available to chats, comparisons, orchestration and agent systems.
- `/api/auth/providers` now advertises `huggingface.enabled`; the login page shows the Hugging Face option only when the server has OAuth configured.
- Providers page action renamed to “Log in with Hugging Face”, matching the same account connection used by the login flow.
- Five API tests with a local fake Hugging Face token/userinfo server covering capability discovery, user creation, provider connection, browser binding, replay rejection and email-conflict handling.

### Changed

- `HuggingFaceProfile` now carries `emailVerified`, and AI-account creation requires a verified email.
- The default `HACINGHUB_HF_CALLBACK_URL` is now `/api/auth/huggingface/callback`. Either callback route forwards a state that belongs to the other flow, so one registered Hugging Face callback serves account login and provider connection.
- Version bumped to 0.4.0 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation.

## [0.3.1] - 2026-12-06

The command-line release: HacingHub gains a first-class CLI, GitHub App integration, broader provider coverage and a rebuilt workspace interface, merged with the Firebase social sign-in work from 0.3.0.

### Added

- `@hacinghub/cli` command-line client (`hacinghub`) for accounts, providers, models, multi-chat, comparison, orchestration, custom agent systems, tools and approvals, usage, health and the GitHub App. Supports streaming, `--json`, config files with `0600` permissions and stdin API-key login.
- CLI prompt ergonomics: `chat send --file` and `--system-file` read long prompts and system instructions from disk, and `chat export --format markdown` writes a readable transcript.
- CLI model inspection: `models show` prints provider, context, output limit, pricing, capabilities and enabled state. Model and provider lookup now accepts provider-qualified IDs and unique partial names.
- Keyboard shortcut sheet (`?` or the help button) documenting global, palette and multi-chat composer shortcuts.
- Command palette now searches recent conversations alongside pages and creation actions, and exposes the shortcut sheet directly.
- The workspace runtime badge links to the release page, and the web client version is injected from package metadata instead of a hard-coded fallback.
- Platform GitHub App integration using RS256 app JWTs and cached installation tokens. Adds `/api/github/status`, installation/repository/issue/pull routes, optional write operations, and `github_read` / `github_write` agent tools.
- Documentation for the [CLI](docs/cli.md) and [GitHub App](docs/github-app.md), plus GitHub App environment variables in `.env.example` and the README.
- Multi-method provider ecosystem: Hugging Face Inference, local Ollama and OpenAI-compatible routers alongside API-key, account OAuth and no-credential connection methods.
- Hosted provider presets for xAI, Mistral, DeepSeek, Groq, Qwen, Moonshot, Cohere, Perplexity, Together, Fireworks, Cerebras and OpenRouter, each with a default endpoint and the OpenAI-compatible adapter.
- Provider and model identity is stored with assistant messages and shown with official provider or model-family logos across chat threads, messages, comparison cards, orchestration tasks, agent editors, custom systems and the model registry.
- Hugging Face provider account connection using OAuth 2.0 with PKCE, single-use state, encrypted access/refresh tokens and automatic token refresh.
- AI integration layer for HTTP services, MCP Streamable HTTP servers, external agents, model gateways and installed CLI tools. Operations are named, credentials are encrypted, and every execution is recorded.
- Agent terminal with per-user workspace sessions, real command execution, output capture, timeouts, Linux `prlimit` resource limits, a minimal environment, blocked privileged operations and full command history.
- `terminal_exec` and `integration_call` tools in the agent catalog, both high sensitivity and approval-gated by default.
- Redesigned workspace shell: command palette (`Ctrl/Cmd+K`), grouped navigation, runtime signal panel, integrations workspace, terminal console and a new command-center dashboard.
- `GET /api/providers/oauth/capabilities`, `GET /api/integrations/cli/discover`, `POST /api/providers/oauth/huggingface/start`, `GET /api/providers/oauth/huggingface/callback`, integration CRUD/test/execute routes and terminal session/command routes.
- Documentation for [AI integrations](docs/integrations.md), the [agent terminal](docs/terminal.md), provider connection methods and Hugging Face account connection.

### Changed

- Provider views expose `authMethod`, `accountLabel` and `credentialExpiresAt`; credentials remain encrypted and are never returned.
- Provider credential edits now keep `authMethod` consistent: clearing a key switches to `none`, and adding a key switches to `api_key`.
- The OpenAI-compatible adapter sends `stream_options.include_usage` only for the `openai` kind by default. Compatible endpoints can opt in through provider config.
- MCP requests send the `MCP-Protocol-Version` header after initialization, and streamed OpenAI-compatible error events are normalized instead of producing an empty success.
- Terminal sessions return to `ready` after a timed-out command so the session status does not stay stuck.
- The dashboard reports only real provider credentials, rather than counting mock or local-only providers as connected.
- Multi-chat can show archived threads and restore them, instead of hiding archived conversations with no way back.
- Integrations can be edited from the workspace, including operations, endpoint and credential rotation.
- The provider adapter context refreshes expiring Hugging Face tokens before chat, streaming, discovery and health checks.
- OpenAI-compatible discovery and health checks treat a missing model listing (404/405) as reachable without inventing models; those providers accept model IDs added manually.
- The dashboard, providers page, layout and visual system were rebuilt around the expanded platform surface.

### Security

- GitHub App access is admin-only by default, writes are disabled until `HACINGHUB_GITHUB_APP_WRITE_ENABLED=1`, and installation tokens are cached only in API memory. `github_write` remains approval-gated for agents.
- Terminal commands run in a restricted subprocess with a minimal environment, process-group timeout kill, output caps and blocked privileged patterns. This is documented as a workspace boundary, not a hardened VM.
- Terminal workspaces are created with mode `0700`. Documentation states that commands run as the API process user and are not filesystem-confined.
- Integration HTTP operations are pinned to the configured origin; CLI operations pass through the terminal policy; credentials stay encrypted at rest.
- The `http_fetch` guard rejects IPv4-mapped and IPv4-compatible IPv6 addresses, so private targets cannot be reached through an IPv6 literal.
- Workspace file tools resolve real paths before reading or writing, so a symlink cannot move a file operation outside the user workspace.
- Terminal execution, integration execution, provider network checks and the provider OAuth callback have per-route rate limits.

### Fixed

- Clearing an integration API key or basic password now removes the stored credential instead of leaving the previous secret active.
- The provider OAuth fallback redirect now derives from the actual request origin instead of the first configured CORS origin.
- Fixed an undefined CSS variable on the sign-in separator.
- Refreshed the README screenshots against the redesigned workspace.
- Provider logos no longer depend on a runtime icon package; the marks are embedded in the web client.

### Added (previous)

- Optional GitHub sign-in using a GitHub App's OAuth credentials. The flow supports account creation from a verified GitHub email, explicit linking from Settings, hashed one-time state and exchange codes, allowed redirect origins, and a browser-bound exchange that blocks login CSRF.
- `GET /api/auth/providers` lets clients show only the sign-in methods the server actually supports.
- Settings can disconnect GitHub from accounts that also use a password. OAuth-only accounts cannot disconnect their only sign-in method.

### Security

- GitHub access tokens are exchanged and discarded server-side. GitHub identities are stored as id, login and avatar URL only.
- A GitHub email that already belongs to a password account is never merged automatically; the user signs in with the password and connects GitHub explicitly.

## [0.3.0] - 2026-12-07

Firebase social sign-in and a no-server first-run experience.

### Added

- Firebase Authentication social sign-in for Google, Microsoft and GitHub. The frontend signs in with the Firebase JS SDK, then exchanges the verified ID token at `POST /api/auth/firebase` for a HacingHub session.
- `oauth_identities` persistence links Firebase provider identities to local users. Social-only accounts have no usable password and can still use the platform.
- No-server mode: a social user can sign in and land on home before choosing a HacingHub server, with an honest empty state and a connect card instead of fabricated platform data.
- Professional login and home refresh, including account cards, provider marks, avatar display and the `ServerConnect` component.

### Security

- Firebase ID tokens are verified against the project JWKS with issuer, audience, expiry and verified-email checks. Only Google, Microsoft and GitHub sign-in providers are accepted.
- The Firebase web configuration is public client configuration; provider secrets stay in the Firebase console.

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
