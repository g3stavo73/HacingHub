# Changelog

All notable changes to HacingHub are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [Unreleased]

## [0.7.0] - 2026-12-09

The setup release: HacingHub now asks how you want to run it before dropping you into the workspace, the CLI and app downloads are real, and the default model list is limited to free small Qwen and DeepSeek builds.

### Added

- First-run platform chooser on Home: **CLI**, **App** and **Web (Cloud)**. The choice is stored in `localStorage` and can be changed from the Home kicker.
- `/download/app`: Android, Linux, Windows and macOS cards. Each selection starts the matching executable or archive download from the latest GitHub release.
- `/download/cli`: a step-by-step source install with copyable commands, requirements, server note and links to the CLI guide and releases.
- Direct release asset links on the landing page for Windows, Linux and Android; macOS keeps the releases page because it has two architectures.
- `HacingHub Free · Ollama` starter models, including small Qwen 2.5, DeepSeek R1 1.5B and DeepSeek Coder 1.3B entries. Large models are not seeded.
- "Get HacingHub" navigation entry and command-palette action.
- `docs/release-notes-0.7.0.md`.

### Changed

- Navigation labels are consistent across the sidebar and command palette: Home, Chat, Arena, Orchestra, Agent systems, Tools & integrations, Providers & models, Usage, Get HacingHub and Customize.
- The Home starter-model strip explains that free small models are pulled through Ollama on the server; no API key is required and large models are not included by default.
- Landing download cards now point at the latest release assets instead of the generic releases page where a direct asset exists.
- Version bumped to 0.7.0 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation.

## [0.6.5] - 2026-12-08

The no-server release: every page stops calling an API that is not there, the chat gains visible reasoning, a project folder and an inline workspace panel, and the server address moves out of the main path.

### Added

- Visible reasoning in chat: streamed `reasoning` events render in a collapsible "Thinking" block, persisted with the message and reloaded from history. It is the model's real reasoning or nothing — no invented text.
- Per-conversation project folder: `conversations.project_slug` groups files under `<dataDir>/workspace/<userId>/projects/<slug>`, is injected into the model's system prompt, and is editable from the chat inspector or the new-chat dialog.
- Workspace panel in chat: file tree and text preview over the conversation's project folder, with insert-path, Open in IDE, Terminal and VS Code actions.
- Compact terminal in the chat inspector, scoped to the conversation's project folder and backed by the real terminal API.
- Rich / Simple switch in chat: rich shows the inspector and workspace panels, simple shows only the conversation; the choice persists in `localStorage`.
- Chat sidebar: New chat button, dismissible "Get more done with agents" card, Recent / Older groups and an account row.
- Landing: "Your agents. Your models. Your runtime." positioning, automation template cards, an integrations grid (GitHub, Slack, Jira, Linear, Notion) and a download menu that lists the real install paths.
- Agent Tools → Integrations: GitHub, Slack, Jira and Linear MCP templates. They start with an empty server URL; no vendor endpoint is assumed.
- IDE and Terminal accept a `root` scope (`/ide?root=projects/<slug>`, `/terminal?new=1&root=...`), so both open on the conversation's project folder.
- Per-run **team board** for orchestration and agent systems: `team_status` and `team_post` tools, a compact board snapshot injected before every agent step, `board` on both run views, a Team board tab on Orchestration and a Team board section in the Agent Systems run modal. See `docs/team-board.md`.
- Per-agent terminal sessions: during a run, `terminal_exec` namespaces the session as `<requested>-<agentKey>`, so each agent has its own cwd and command history while the workspace files stay shared.
- `docs/release-notes-0.6.5.md`.

### Fixed

- `Request failed with HTTP 404` on the static Pages build: Chat, Arena, Orchestration, Agent Systems, Terminal, IDE, Usage and Agent Tools now check `serverConnected` before calling the API and show a "server required" state instead of requesting `/api` from the Pages host. Providers no longer fires a silent OAuth-capabilities 404 on every visit.
- Server-origin validation moved to `apps/web/src/api.ts`, so its test no longer imports Firebase and no longer fails without a valid API key. The validator now rejects malformed and non-http(s) origins instead of accepting any string with a scheme.
- Anthropic extended thinking no longer fails on its own defaults: the adapter raises `max_tokens` above the thinking budget and omits `temperature`/`top_p`, which the API rejects while thinking is enabled.
- Auth bootstrap no longer calls `/auth/me` (or a stale OAuth exchange) when the standalone build has no server; it goes straight to the demo state.
- Conversation setting and project-folder saves only show a success toast when the PATCH actually succeeded.

### Changed

- Removed the "HacingHub Cloud" claims from the app and landing page. There is no public hosted API, so the copy now says browser demo plus an optional self-hosted server instead of implying a cloud backend exists.
- Version bumped to 0.6.5 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation.

## [0.6.0] - 2026-12-08

The simplification release: the interface is reorganized around a small primary nav and a Mode picker, Agent Tools absorbs Integrations, agents get team rules and a terminal thinking loop, every conversation gets its own context store, the IDE edits the agent workspace, and the web client works as a labeled demo with no server.

### Added

- "More" menu in the primary nav: Arena, Orchestration, Agent Systems, Terminal, IDE and Usage move behind **More**; the primary nav is Chat, Providers, Agent Tools and Settings.
- Dashboard composer Mode picker (Chat / Compare / Collaborate) replacing the separate Chat, Compare and Collaborate tabs; Compare and Collaborate are modes of the one composer.
- Agent Tools restructured into three sections — Skills (Habilidades, the tool catalog), MCP and Integrations — deep-linkable at `/tools?section=skills|mcp|integrations`. The standalone Integrations page is deleted; the GitHub App card now lives in Agent Tools → Integrations.
- IDE at `/ide`: file tree (6 levels, 2000 entries, hidden files excluded) and text editor over the per-user workspace (`<dataDir>/workspace/<userId>`), with `GET /api/ide/tree`, `GET /api/ide/file` and `PUT /api/ide/file` (text files, 1 MB max). The signed-in user's own edits need no approval; agents can never reach the IDE endpoints and write only through the approval-gated `file_write` tool.
- Agent behavior settings (Settings → Agent behavior), persisted per user and injected into every orchestration and agent-system run's system prompt: `teamInstructions` (editable team rules; empty restores the built-in defaults) and `terminalThinking` (think → terminal → think loop with an investigate-first rule, on by default). See `docs/agent-behavior.md`.
- Per-conversation SQLite context stores: each conversation gets its own store file(s) under `<dataDir>/conversations/<userId>/<conversationId>/` (`context-0001.sqlite`, …), 1,000,000 estimated tokens per file (characters / 4, an estimate, not a tokenizer count) with automatic rollover to a new file. Context is lazy-loaded only through `GET /conversations/:id/context` (and `/stats`); chat turns are mirrored into the store best-effort. See `docs/conversation-storage.md`.
- Client-side demo mode: with no server connected, the dashboard hero composer answers with labeled canned demo replies in the browser only (thread in `localStorage`, never sent anywhere). Real models, providers, agents and the terminal still need a connected HacingHub server. Superseded in 0.6.5: there is no hosted Cloud; the static client runs a demo and the CLI is a client of a self-hosted API.
- Landing page: hamburger nav on mobile and a Download menu (browser demo, the desktop/Android apps, or clone via terminal).
- New docs: `docs/agent-behavior.md`, `docs/conversation-storage.md`, `docs/ide.md`, `docs/release-notes-0.6.0.md`.

### Changed

- Pure black/white themes across the app and landing: light is pure white (`#ffffff`) surfaces with black (`#000000`) text, dark is pure black surfaces with white text; depth comes from hairlines, not gray-tinted surfaces. The logo now has transparent corners and a rim so it reads on both.
- The 0.5.0 screenshots (`docs/assets/overview.png`, `docs/assets/comparison.png`) were removed from the README: they predate the 0.6.0 redesign and no longer match the interface. They will be recaptured from the 0.6.0 UI; the files are still in `docs/assets/` but unreferenced.
- Version bumped to 0.6.0 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation. The version test now also asserts the CHANGELOG entry, the landing eyebrow and the README artifact names.

## [0.5.0] - 2026-12-07

The control-room release: the GitHub App is wired into the workspace, every account starts with models that need no API key, agents can use the terminal, and the interface goes light-first with real settings.

### Added

- Platform GitHub App integration in the workspace: the AI Integrations page shows the App card with installation status, permissions and install link, plus a Test connection action backed by `POST /api/github/test`. The API accepts the `GITHUB_APP_*` environment aliases alongside `HACINGHUB_GITHUB_APP_*` and defaults to the hacinghub App (ID 6101774) when no ID is configured.
- Default models with no API key and no auth: every account now starts with a "HacingHub Demo" provider (mock kind; `demo-general` and `demo-coder`, deterministic canned responses clearly labeled as demo, never presented as real model output) and a "Local Ollama" provider (`llama3.2:3b` for general chat and `qwen2.5-coder:1.5b` for coding, suggested models that work when Ollama runs on the same computer as the API server). `demo-general` is the default model until the user picks another. Mock model discovery now returns the demo catalog instead of an empty list.
- Terminal as an agent tool: agents in orchestration and custom agent systems can now use `terminal_exec` — it is in the default tool allowlist (still high sensitivity and approval-gated, never pre-approved) and the agent system prompt now lists the agent's allowed tools with their descriptions and arguments, so models know the terminal exists. The standalone Terminal page stays as the user's manual console.
- Settings page with Theme (Light / Dark / System plus mint, blue, violet and amber accent presets), Language (English / Portuguese, translating the onboarding banner) and Notifications preferences; accent, language and notification choices persist in localStorage.
- Providers page grouped by connection status with one clear setup action and plain-language setup hints per provider, plus a guided 3-step setup flow (pick provider → credential → register, test and done) and a Usage section per provider.
- HacingHub logo (connected-nodes HH monogram) wired as app favicon, sidebar mark, login brand, landing header/favicon and README/docs asset.
- First-run onboarding banner on the home screen that walks through connecting a provider and enabling a model, with plain-language labels throughout.
- Narrow-screen service status: a compact status badge in the topbar (worst of API/DB/Worker/Policy) replaces the hidden cluster below 1040px and links to Settings → Runtime services.
- Release workflow gate: the release workflow now runs `./scripts/verify.sh` in a `verify` job (same suites as CI) before packaging desktop, Android or Pages artifacts, so a broken tagged commit cannot publish.

### Changed

- Light-first default theme across the app and landing page; the dark theme is complete in the app and landing with a labeled "Tema: Claro/Escuro" toggle.
- Home screen reorganized around the setup state: the dashboard centers on getting a provider and model ready instead of assuming a configured server.
- Breadcrumbs truncate with ellipsis on narrow screens and the middle segments hide below 620px; the sidebar drawer has a single canonical definition (previously two competing ones left navigation unreachable at 861–900px).
- Desktop layout uses more of the width above 1600px (content up to 1680px, hero composer up to 880px); terminal bottom cards go 2-column between 901–1180px.
- Version bumped to 0.5.0 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation. `/healthz` and the MCP `clientInfo` version now derive from the single `VERSION` exported by the API platform routes instead of separate literals. The ASP.NET web host reports only the .NET runtime version and has no application version to bump.
- New `apps/api/test/version.test.ts` asserts every version source agrees, so a future bump cannot drift silently.

### Fixed

- Agents' tool budget no longer consumes two calls for the first tool invocation.
- `terminal_exec` with a timeout above 20s is no longer killed by the tool wrapper; tools can declare their own handler timeout (terminal declares 120s).
- Terminal sessions can no longer be created while terminal execution is disabled.
- Terminal output caps are now enforced exactly per stream instead of overshooting by a whole chunk.
- Terminal session listing no longer issues extra queries per session.
- `PATCH /providers/:id` now enforces the same base-URL requirement as `POST` for `external`/`compatible` providers.
- A stored provider credential that can no longer be decrypted now fails with a clear "stored credential unreadable" error instead of sending an unauthenticated request that surfaced as a provider 401.
- Approving an already-decided approval now reports `alreadyDecided` instead of silently pretending success.
- The `rm -rf /` denylist now also blocks `/*`, `/tmp/../` and other trivially equivalent root-delete spellings.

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
