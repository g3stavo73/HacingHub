# HacingHub 0.7.0 — Release Notes

## Highlights

**Choose how you run it.** Home now opens with one clear question: CLI, App or Web (Cloud). CLI goes to a copyable source-install guide. App asks for Android, Linux, Windows or macOS and starts the matching download. Web (Cloud) continues into the browser workspace. The choice is remembered and can be changed from the Home kicker.

**Downloads that actually download.** The app page links directly to the latest release assets: `HacingHub-win32-x64.zip`, `HacingHub-linux-x64.zip`, the two macOS zips and the Android APK. The landing page uses the same direct links where a single asset exists.

**Free small models, not large ones.** Every account still gets the no-key demo provider, and the seeded Ollama catalog now includes small Qwen and DeepSeek builds: Qwen2.5 1.5B, Qwen2.5 Coder 0.5B, DeepSeek R1 1.5B and DeepSeek Coder 1.3B, plus the existing small Llama, Gemma and TinyLlama entries. The provider is labelled **HacingHub Free · Ollama**. It uses free local models, but Ollama must run on the same computer as the HacingHub server. Large models are not seeded or downloaded automatically.

## What changed

### Added

- First-run run-mode chooser on Home with CLI, App and Web (Cloud) paths.
- `/download/app` with Windows, Linux, macOS (Apple silicon and Intel) and Android download actions.
- `/download/cli` with copyable install commands, requirements and links to `docs/cli.md`.
- Direct latest-release download URLs for desktop and Android assets.
- Small DeepSeek defaults in the Ollama catalog and a `HacingHub Free · Ollama` provider label.
- Home starter-model strip listing the free small models.
- "Get HacingHub" navigation entry and command-palette action.

### Changed

- Navigation labels are consistent between the sidebar and command palette.
- The landing page release label is 0.7.0 and its Windows, Linux and Android cards point at direct assets.
- Version bumped to 0.7.0 across the API, CLI, web, shared, desktop, Python worker, PHP gateway, .NET policy engine and documentation.

### Fixed

- The first-run experience previously had no way to choose CLI, app or browser use.
- Download cards previously sent users to the generic releases page instead of starting the matching download.
- The default Ollama list had no DeepSeek entries; it now includes only small DeepSeek builds.

## Downloads

- **Windows** — `HacingHub-win32-x64.zip` (unsigned)
- **Linux** — `HacingHub-linux-x64.zip`
- **macOS** — `HacingHub-darwin-arm64.zip` (Apple silicon) and `HacingHub-darwin-x64.zip` (Intel), unsigned and not notarized
- **Android** — `HacingHub-android-0.7.0-debug.apk` (debug-signed, sideload only)
- **Web / Pages** — `hacinghub-pages-0.7.0.zip` (static client; runs a labeled in-browser demo without a server, needs a HacingHub server for real models)
- **Checksums** — `SHA256SUMS`

## Honest limits

- There is no public hosted HacingHub API. The Pages site and the Android app are static clients and need a reachable HacingHub server for real models, providers, agents and the terminal.
- The CLI is installed from source. No npm package or Docker image is published.
- `HacingHub Free · Ollama` is a free local-model path, not a hosted model service. Ollama must run on the same computer as the HacingHub server, and the models are downloaded by Ollama, not by HacingHub.
- The default model list is small-model only. Large models are not seeded, bundled or downloaded automatically; you can pull one yourself if your hardware supports it.
- Desktop builds are unsigned and macOS builds are not notarized. Android is debug-signed for sideloading, not the Play Store.
- The first-run choice is local to the browser profile. It does not change server permissions or the models available to the account.
