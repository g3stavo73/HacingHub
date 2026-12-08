# HacingHub 0.5.0 — Release Notes

## Highlights

**Terminal as an agent tool.** Agents in orchestration and custom agent systems can now use the terminal: `terminal_exec` is in the default tool allowlist, and the agent system prompt lists the agent's allowed tools with their descriptions and arguments, so a model knows the terminal exists and how to call it. It stays high sensitivity and approval-gated — never pre-approved — and every call goes through the existing allowlist, budget, and policy checks. The standalone Terminal page remains the user's manual console.

**Default models, no key needed.** Every account now starts with models that work without any API key or sign-in:

- **HacingHub Demo** — `demo-general` (general chat) and `demo-coder` (coding). Deterministic canned responses, clearly labeled as demo, never presented as real model output. `demo-general` is the default model until you pick another.
- **Local Ollama** — `llama3.2:3b` (general) and `qwen2.5-coder:1.5b` (coding), suggested models that work when Ollama runs on the same computer as the HacingHub API server. Run `ollama pull llama3.2:3b` / `ollama pull qwen2.5-coder:1.5b` to get them; no weights are bundled.

**A calmer interface.** The home screen is reorganized around setup state, providers get a guided 3-step setup flow, the whole interface was polished for consistency, and mobile and desktop layouts are fixed (narrow-screen service status, breadcrumb truncation, a working drawer at every width, wider desktop layout).

## What changed since 0.4.0

### Added

- GitHub App integration in the workspace: the AI Integrations page shows the App card with installation status, permissions and install link, plus a Test connection action (`POST /api/github/test`). The API accepts `GITHUB_APP_*` environment aliases and defaults to the hacinghub App (ID 6101774).
- Settings with Theme (Light / Dark / System plus mint, blue, violet and amber accents), Language (English / Portuguese) and Notifications preferences.
- Providers grouped by connection status with one clear setup action, plain-language setup hints, a guided 3-step setup flow, and a per-provider Usage section.
- HacingHub logo (connected-nodes HH monogram) as app favicon, sidebar mark, login brand, landing header/favicon and README/docs asset.
- First-run onboarding banner on the home screen.
- Narrow-screen service status badge in the topbar linking to Settings → Runtime services.
- Release workflow gate: the release workflow now runs the full verification suite before packaging, so a broken tagged commit cannot publish.

### Fixed

- Agents' tool budget no longer consumes two calls for the first tool invocation.
- `terminal_exec` with a timeout above 20s is no longer killed by the tool wrapper.
- Terminal sessions can no longer be created while terminal execution is disabled; output caps are enforced exactly; session listing no longer issues extra queries per session.
- `PATCH /providers/:id` now enforces the same base-URL requirement as `POST`.
- A stored provider credential that can no longer be decrypted now fails with a clear "stored credential unreadable" error.
- Approving an already-decided approval now reports `alreadyDecided`.
- The `rm -rf /` denylist now also blocks `/*`, `/tmp/../` and other trivially equivalent spellings.
- The sidebar drawer is reachable at every width (it was unreachable at 861–900px).

## Downloads

- **Windows** — `HacingHub-win32-x64.zip` (unsigned)
- **Linux** — `HacingHub-linux-x64.zip`
- **macOS** — `HacingHub-darwin-arm64.zip` (Apple silicon) and `HacingHub-darwin-x64.zip` (Intel), unsigned and not notarized
- **Android** — `HacingHub-android-0.5.0-debug.apk` (debug-signed, sideload only)
- **Web / Pages** — `hacinghub-pages-0.5.0.zip` (static client; connect it to a HacingHub server you control)
- **Checksums** — `SHA256SUMS`

## Honest limits

- There is no public hosted HacingHub API: the Pages site and the Android app are static clients and need a reachable HacingHub server. Provider and GitHub App test actions cannot run from the static site alone.
- The GitHub App reports "not configured" until a private key is generated and set on the server (`HACINGHUB_GITHUB_APP_PRIVATE_KEY`); installation and read-only status work without it.
- Local Ollama works only when Ollama runs on the same computer as the API server. The hosted Pages site cannot reach an Ollama on your computer — run HacingHub locally or use the desktop build.
- The terminal is a restricted subprocess in a per-user workspace, not a virtual machine or hardened container. The denylist is a tripwire against accidents, not a sandbox boundary; approval and the per-user workspace remain the real controls.
- Desktop packages are unsigned; Android is debug-signed and intended for sideloading, not the Play Store.

## Full changelog

See [CHANGELOG.md](CHANGELOG.md) for the complete 0.5.0 entry.
