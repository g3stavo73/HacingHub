# Packaged applications

HacingHub ships four distribution shapes from one web client and one API runtime.

| Shape | Source | Build output | Runtime model |
| --- | --- | --- | --- |
| Desktop | `apps/desktop` | `dist/apps/HacingHub-<platform>-<arch>.zip` | Electron starts a bundled Fastify server and opens the local web client |
| Android | `apps/web/android` | `apps/web/android/app/build/outputs/apk/debug/app-debug.apk` | Capacitor loads the standalone web client; a server origin is optional and needed only for real models |
| Static web | `apps/web` (`build:standalone`) | `apps/web/dist` | Demo by default; a saved or build-time server origin is optional |
| GitHub Pages | `docs/pages`, `apps/web` (`build:pages`) | `site/` | Landing page plus the static client under `/app/` |

## Desktop

```bash
npm run build -w @hacinghub/shared
npm run build -w @hacinghub/web
npm run build -w @hacinghub/desktop
npm run package -w @hacinghub/desktop
```

`npm run package` uses `@electron/packager` and downloads the Electron runtime for each target. It emits portable zips for Linux x64, Windows x64, macOS arm64 and macOS x64. The packages are not signed or notarized.

The Electron main process:

1. reserves a loopback port;
2. starts `build/server.cjs` with `ELECTRON_RUN_AS_NODE=1`, a user-data directory and the bundled web build;
3. waits for `/healthz`;
4. loads `http://127.0.0.1:<port>` in a sandboxed `BrowserWindow`.

The desktop database and secrets live under the Electron user-data directory. Set `HACINGHUB_SMOKE_TEST=1` and `HACINGHUB_SMOKE_OUT=<path>` to make the window write a JSON marker and quit after `did-finish-load`.

Linux smoke test in a headless environment:

```bash
xvfb-run -a env HACINGHUB_SMOKE_TEST=1 HACINGHUB_SMOKE_OUT=/tmp/hh-smoke.json \
  ./node_modules/.bin/electron apps/desktop --no-sandbox
```

## Android

Prerequisites: Node.js 24+, JDK 21 and an Android SDK with platform and build tools matching `apps/web/android/variables.gradle`.

```bash
npm run build:standalone -w @hacinghub/web
(cd apps/web && npx cap sync android)
(cd apps/web/android && ./gradlew assembleDebug)
```

The APK is debug-signed so it can be sideloaded. It is not a Play Store artifact. The Android shell allows cleartext traffic so a self-hosted HTTP instance can be reached; prefer HTTPS.

## Static web and Pages

```bash
npm run build:standalone -w @hacinghub/web   # base /
npm run build:pages -w @hacinghub/web        # base /HacingHub/app/
node scripts/assemble-pages.mjs
```

Standalone builds use hash routing. The server field is optional and lives under the advanced section; with no saved or build-time origin the client runs in demo mode instead of calling `/api` on the static host. The Pages workflow builds the same client, copies the landing page from `docs/pages`, and force-pushes the result to the `gh-pages` branch. Repository Pages serves that branch at https://g3stavo73.github.io/HacingHub/.

With no server connected, the static client is still usable: the dashboard hero composer runs a labeled in-browser demo (canned replies, `localStorage` only, no model). Every page that needs the API — Chat, Arena, Orchestration, Agent Systems, Terminal, IDE, Usage and Agent Tools — checks `serverConnected` first and shows a "server required" state instead of requesting `/api` from the Pages host. That guard is what removed the `Request failed with HTTP 404` banner in 0.6.5. Real models, providers, agents and the terminal need a server origin. The landing page offers a Download menu (the browser demo, the desktop/Android apps, build from source or clone via terminal), automation template cards and an integrations grid for GitHub, Slack, Jira, Linear and Notion. There is no published npm package or Docker image; the repository is the supported source install path.

Set `VITE_BASE` to override the asset base. For a custom domain, use `VITE_BASE=/app/` when building the Pages client. The branch deployment needs only `contents: write`; enabling Pages itself is a one-time repository setting.

## Connecting a remote client

The static web and Android clients call `<origin>/api`. The server must allow their origins:

```bash
HACINGHUB_CORS_ORIGINS="https://g3stavo73.github.io,capacitor://localhost,http://localhost" \
  npm run dev:api
```

Capacitor's Android WebView uses `https://localhost` on current Capacitor versions; include both `http://localhost` and `capacitor://localhost` if you also test iOS. The API must be reachable from the device. A server bound to `127.0.0.1` is not reachable from a phone on the same network.

## Verification limits

- Linux desktop packaging and Electron startup were executed locally under Xvfb.
- Windows and macOS packages were cross-packaged on Linux; they were not executed on those operating systems.
- The Android APK was built and inspected, but was not installed on a physical device or emulator.
- The Pages workflow publishes a `gh-pages` branch; GitHub Pages serves it with the legacy branch builder. The deployed overview and `/app/` client were fetched over HTTPS after release.
