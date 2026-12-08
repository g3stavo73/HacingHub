# HacingHub 0.6.0 — Release Notes

## Highlights

**A simpler interface.** The primary nav is now just Chat, Providers, Agent Tools and Settings — Arena, Orchestration, Agent Systems, Terminal, IDE and Usage live under a **More** menu. The dashboard composer has a Mode picker (Chat / Compare / Collaborate) instead of separate tabs: Compare and Collaborate are modes of the one composer, not three destinations.

**Agent Tools, one home for tools.** Skills (Habilidades), MCP servers and Integrations are now three sections of Agent Tools (`/tools?section=skills|mcp|integrations`). The standalone Integrations page is gone, and the GitHub App card moved with it to Agent Tools → Integrations.

**Agents that investigate before they code.** Two new agent behavior settings (Settings → Agent behavior) are injected into every orchestration and agent-system run's system prompt: team instructions — role boundaries, take turns, don't silently correct or overwrite a teammate — and a terminal thinking loop (think → terminal → think, investigate first, never emit code without thinking). Both are prompt instructions: they steer the model, they cannot force it to reason, and the run transcript is the only way to check compliance.

**Every conversation keeps its own context.** Each conversation gets its own local SQLite store (`context-0001.sqlite`, …), 1,000,000 estimated tokens per file (characters / 4 — an estimate, not a tokenizer count) with automatic rollover to a new file. Context loads lazily when you open a conversation, and chat turns are mirrored into the store as you talk. The stores live on the server's disk: no hosted sync, no backup, no per-user encryption on disk — copy the data dir to back them up.

**An IDE for the agent workspace.** `/ide` is a file tree plus text editor over the same private per-user workspace the file tools and terminal use. Your own edits need no approval; agents can never touch the IDE endpoints and write only through the approval-gated `file_write` tool.

**The Web is the Cloud — and it demos without a server.** With no server connected, the dashboard hero composer still works as a labeled in-browser demo: canned replies, stored in that browser only, nothing sent anywhere. Real models, providers, agents and the terminal need a connected HacingHub server. The CLI is a client of the API, not something the Cloud depends on.

**Pure black and white.** Light is pure white surfaces with black text, dark is pure black surfaces with white text — no gray-tinted surfaces anywhere. The logo has transparent corners and a rim so it reads on both.

## What changed since 0.5.0

### Added

- "More" menu (Arena, Orchestration, Agent Systems, Terminal, IDE, Usage); primary nav is Chat, Providers, Agent Tools, Settings.
- Dashboard composer Mode picker (Chat / Compare / Collaborate) replacing the tabs.
- Agent Tools sections: Skills (Habilidades), MCP, Integrations — deep-linkable via `?section=`; the standalone Integrations page is deleted.
- IDE at `/ide` with `GET /api/ide/tree`, `GET /api/ide/file` and `PUT /api/ide/file` (text files up to 1 MB, 6 levels / 2000 entries in the tree, hidden files excluded).
- Agent behavior settings: `teamInstructions` and `terminalThinking`, persisted per user and injected into the agent system prompt for orchestration and custom agent systems.
- Per-conversation SQLite context stores with 1M estimated-token limit, auto-rollover, lazy loading (`GET /conversations/:id/context`, `/stats`, `POST /conversations/:id/context`) and best-effort mirroring of chat turns.
- Client-side demo mode for the dashboard hero composer when no server is connected.
- Landing page hamburger nav on mobile and a Download menu (HacingHub Cloud, the apps, clone via terminal).
- New docs: agent behavior settings, conversation storage, IDE, and these release notes.

### Changed

- Pure black/white themes in the app and on the landing; logo updated with transparent corners and a rim.
- The 0.5.0 screenshots were removed from the README — they predate the redesign and no longer match the interface. Fresh 0.6.0 screenshots will be captured and restored.
- Version bumped to 0.6.0 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation.

## Downloads

- **Windows** — `HacingHub-win32-x64.zip` (unsigned)
- **Linux** — `HacingHub-linux-x64.zip`
- **macOS** — `HacingHub-darwin-arm64.zip` (Apple silicon) and `HacingHub-darwin-x64.zip` (Intel), unsigned and not notarized
- **Android** — `HacingHub-android-0.6.0-debug.apk` (debug-signed, sideload only)
- **Web / Pages** — `hacinghub-pages-0.6.0.zip` (static client; runs a labeled in-browser demo without a server, needs a HacingHub server for real models)
- **Checksums** — `SHA256SUMS`

## Honest limits

- There is still no public hosted HacingHub API: the Pages site and the Android app are static clients and need a reachable HacingHub server for real models. Provider and GitHub App test actions cannot run from the static site alone.
- The demo is canned: no model runs in the browser, no code is executed or checked, and the demo thread lives only in that browser's `localStorage`.
- The GitHub App reports "not configured" until a private key is generated and set on the server (`HACINGHUB_GITHUB_APP_PRIVATE_KEY`); installation and read-only status work without it.
- Agent behavior settings are prompt instructions only. A model can ignore the team rules, skip the investigation, or rewrite a teammate's work anyway; there is no runtime enforcement.
- Context stores are local files with estimated token counts (characters / 4). Do not use them for billing or exact model context windows; they are a storage budget, with no full-text search and no per-entry encryption at rest.
- The IDE is a plain text editor: no syntax highlighting, IntelliSense, cross-file search or terminal inside it; text files only, 1 MB maximum.
- Local Ollama works only when Ollama runs on the same computer as the API server. The hosted Pages site cannot reach an Ollama on your computer — run HacingHub locally or use the desktop build.
- The terminal is a restricted subprocess in a per-user workspace, not a virtual machine or hardened container. The denylist is a tripwire against accidents, not a sandbox boundary; approval and the per-user workspace remain the real controls.
- Desktop packages are unsigned; Android is debug-signed and intended for sideloading, not the Play Store.

## Full changelog

See [CHANGELOG.md](CHANGELOG.md) for the complete 0.6.0 entry.
