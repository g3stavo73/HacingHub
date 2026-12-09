# HacingHub 0.6.5 — Release Notes

## Highlights

**One workspace shell.** The web app now shares a single navigation shell, a launchpad home, a thread rail with an inspector, and a mobile dock. The visual system uses editorial serif headings, mono operational labels, a warm-paper light theme, an ink dark theme and an acid-lime signal accent. Existing chat, arena, orchestration, agent systems, tools, usage, settings and authentication flows are preserved.

**No more 404 on the static site.** The GitHub Pages build used to call `/api` on the Pages host, where no API exists, and every page showed `Request failed with HTTP 404`. Chat, Arena, Orchestration, Agent Systems, Terminal, IDE, Usage and Agent Tools now check for a connected server first and show a plain "server required" state instead of making the request. Providers also stopped firing a silent capabilities request on every visit.

**Reasoning you can read.** When a model emits reasoning before its answer, the chat shows it in a collapsible Thinking block — streamed live and kept with the message. If the model emits none, there is no block. The text is never invented.

**A workspace per conversation.** A conversation can name a project folder under the user's workspace (`projects/<slug>`). The model receives that folder in its system prompt, and the chat inspector shows the folder tree with a text preview plus Open in IDE and Terminal actions. IDE and Terminal accept the same `root` scope, so all three work on the same files.

**Rich or Simple.** Rich mode keeps the inspector and workspace panels; Simple mode shows only the conversation. The switch is saved in the browser.

**Agents can see each other work.** Orchestration and agent-system runs now share a per-run team board. Agents publish status, findings, questions, claims and artifacts with `team_post`, read the board with `team_status`, and receive a compact snapshot before every step. Each agent also gets its own terminal session, so cwd and command history do not collide.

## What changed since 0.6.0

### Added

- Collapsible Thinking block fed by real `reasoning` stream events and persisted with the message.
- Conversation project folder (`project` in the conversation contract), injected into the chat system prompt.
- Workspace panel in the chat inspector: file tree, preview, insert path, Open in IDE, Terminal and VS Code.
- Compact terminal inside the chat inspector, scoped to the conversation's project folder and backed by the real terminal API.
- Rich / Simple chat switch persisted in `localStorage`.
- Chat sidebar additions: a New chat button, a dismissible "Get more done with agents" card, Recent / Older conversation groups and an account row.
- Landing: "Your agents. Your models. Your runtime." positioning, automation template cards, an integrations grid for GitHub, Slack, Jira, Linear and Notion, and a larger download menu with the real install paths.
- GitHub, Slack, Jira and Linear MCP templates in Agent Tools → Integrations. Each starts with an empty server URL to fill in; no vendor endpoint is invented.
- `root` query scope for the IDE tree/file endpoints and the Terminal create-session flow.
- Per-run team board with `team_status` / `team_post` tools, a live snapshot before every agent step, and board views on Orchestration and Agent Systems.
- Per-agent terminal sessions during a run, isolating cwd and command history by agent key.
- These release notes.

### Fixed

- The `Request failed with HTTP 404` banner on the static build, caused by API calls to the Pages origin with no server configured.
- Providers' silent OAuth-capabilities request without a server.
- The web API test no longer imports Firebase; server-origin validation lives in `api.ts`.
- Anthropic extended thinking with the default settings: the adapter now raises `max_tokens` above the thinking budget and omits `temperature`/`top_p`.
- Auth bootstrap no longer calls `/auth/me` when no server is configured, and conversation saves only toast success after a successful PATCH.

### Changed

- Removed the "HacingHub Cloud" claims from the app and landing page. There is no public hosted API, so the copy now says browser demo plus an optional self-hosted server.
- Version bumped to 0.6.5 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation.
- Redesigned the web workspace and login around the same shell and copy language. Login keeps social sign-in, email/password, Hugging Face and the optional self-hosted server field.

## Downloads

- **Windows** — `HacingHub-win32-x64.zip` (unsigned)
- **Linux** — `HacingHub-linux-x64.zip`
- **macOS** — `HacingHub-darwin-arm64.zip` (Apple silicon) and `HacingHub-darwin-x64.zip` (Intel), unsigned and not notarized
- **Android** — `HacingHub-android-0.6.5-debug.apk` (debug-signed, sideload only)
- **Web / Pages** — `hacinghub-pages-0.6.5.zip` (static client; runs a labeled in-browser demo without a server, needs a HacingHub server for real models)
- **Checksums** — `SHA256SUMS`

## Honest limits

- There is still no public hosted HacingHub API. The Pages site and the Android app are static clients and need a reachable HacingHub server for real models, providers, agents and the terminal.
- "Server required" states are a guard, not a backend. They stop the 404 and explain the limit; they do not make the static site able to run models.
- Automation template cards are entry points, not a scheduler. They open the relevant experience and run when you launch them; event triggers are not implemented.
- No npm package or Docker image is published. The landing download menu links to the browser app, desktop/Android releases and the source build; it does not offer commands that would fail.
- The chat sidebar groups conversations into Recent and Older and adds an account row. There is no separate Leaderboard or Inbox page.
- The compact terminal lives in the chat inspector, not inline in the message stream. Chat is still a model conversation; agent runs are a separate experience.
- Reasoning is shown only when the provider/model actually emits it. Providers that return no reasoning show no Thinking block; the app does not synthesize one.
- The project folder is a directory scope, not a Git repository manager. The app does not clone, branch or commit; `.git` only exists if you create it with the terminal.
- The workspace panel is a small read/preview tree. The full editor is still the IDE page; both are plain text, 1 MB maximum per file.
- Rich / Simple changes what the chat shows; it does not change what the server stores.
- The team board is a collaboration log, not a lock manager. A `claim` entry is advisory: two agents can still edit the same file. Board entries are model-generated and rendered as plain text; they are not executed.
- Per-agent terminal sessions isolate cwd and command history, not the workspace files. The terminal remains a restricted subprocess, not a container or VM boundary.
- Desktop packages are unsigned; Android is debug-signed and intended for sideloading, not the Play Store.
