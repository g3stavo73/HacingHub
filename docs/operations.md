# Operations

## Run modes

Development:

```bash
npm run dev
```

Production-style web tier:

```bash
npm run build
HACINGHUB_JWT_SECRET=... HACINGHUB_ENCRYPTION_KEY=... PORT=12000 node apps/api/dist/server.js

# second terminal
ASPNETCORE_URLS=http://0.0.0.0:12001 HACINGHUB_API_ORIGIN=http://127.0.0.1:12000 npm run webhost:start
```

The ASP.NET Core host serves `apps/web/dist` and proxies API traffic to Fastify. Fastify also keeps a static fallback so a single-process deployment can still serve the build, but the ASP.NET host is the normal browser entry point. Vite runs on port 12003 during development and proxies the API. Run the Python worker, C# policy engine and PHP gateway separately or let the API fall back to the TypeScript policy baseline. Provider calls for OpenAI-compatible, Anthropic and Gemini do not require the PHP gateway; it is for `external` adapters.

## Required production secrets

- `HACINGHUB_JWT_SECRET`: signing secret, at least 32 random characters.
- `HACINGHUB_ENCRYPTION_KEY`: base64 encoding of exactly 32 random bytes.
- `HACINGHUB_GITHUB_APP_ID`, `HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH` and `HACINGHUB_GITHUB_APP_SLUG`: optional platform GitHub App. Without them, GitHub App routes report `configured: false`; see [github-app.md](github-app.md).

Without both, production startup fails. Losing the encryption key makes stored provider credentials unreadable; losing the JWT secret invalidates all sessions.

## Health and metrics

| Endpoint | Meaning |
| --- | --- |
| `GET /healthz` | Process is alive; returns version |
| `GET /readyz` | Database responds to `SELECT 1` |
| `GET /metrics` | Prometheus text metrics: HTTP requests/durations, tool invocations, provider calls |
| `GET /api/platform/services` | Service mesh status for the UI |
| `GET /webhost/health` | ASP.NET host status and Fastify reachability |

The UI polls the service list; it does not infer health from a static badge.

## Persistence and backup

Data lives in `HACINGHUB_DATA_DIR`:

```text
hacinghub.db          SQLite database (WAL)
hacinghub.db-wal      write-ahead log while running
secrets.json          development-generated secrets (0600)
workspace/<userId>/   per-user files, terminal sessions and command artifacts
conversations/<userId>/<conversationId>/context-NNNN.sqlite
                      per-conversation context stores (WAL), one file per
                      1,000,000 estimated tokens; see docs/conversation-storage.md
```

The workspace is shared by file tools, the terminal, the IDE and CLI integrations. Back it up with the database when terminal output or generated files matter. Integration credentials live encrypted in the database, not in the workspace.

Back up with SQLite's online backup or by stopping the API and copying the database plus WAL/SHM — and the `conversations/` directory with it, since context stores are separate files. Do not copy only the main file while a writer is active. Test restore into a separate data directory before relying on it.

Retention is a settings value in the UI. The current implementation stores it but does not run a deletion job; implement a scheduled prune before claiming automatic retention. Terminal command history and integration runs grow with use; prune them together with conversations if storage matters.

## Migrations

Migrations run at API startup inside a transaction and record versions in `_migrations`. Back up before upgrading. A failed migration aborts startup; inspect the error, fix forward with a new migration, and do not edit an applied entry.

## Scaling

The current runtime is single-node:

- SQLite with WAL and a busy timeout;
- comparison, orchestration and custom runs execute inside the API process;
- SSE subscribers are in-memory.

For horizontal scale, move runs to a queue and workers, replace SQLite with PostgreSQL, and put an event bus between API instances. Do not run multiple API writers against the same SQLite file. The terminal and CLI integrations also assume a shared workspace volume if the API is replicated.

## Incident checklist

1. Check `/healthz`, `/readyz`, `/metrics`, `/webhost/health` and the service chips. A `502 backend_unreachable` from the web host means Fastify is down or `HACINGHUB_API_ORIGIN` is wrong.
2. If provider calls fail, inspect the normalized error code and retryability; verify credentials and upstream status.
3. If policy calls fail, the API falls back to the TypeScript baseline and records `typescript-baseline` in the decision. Restore the policy service to regain the remote engine.
4. If tool calls fail, check approval state, tool enabled state, agent allowlist and budget.
5. If runs are stuck, inspect `orchestration_events` / `agent_run_messages`; cancel and re-run after fixing the cause.
6. If terminal commands fail, check `HACINGHUB_TERMINAL_ENABLED`, the shell path, `prlimit` availability and the command status (`denied`, `timeout`, `failed`). The command history keeps the reason.
7. If integrations fail, run the integration test route, inspect the recorded run, and verify the base URL, operation name and credential state. MCP servers must answer `initialize`.
8. If disk is full, check SQLite WAL growth, workspace files, per-conversation context stores under `conversations/` and logs.

## Logging

Fastify logs are JSON. Authorization headers, API keys and provider credentials are redacted. Use the returned `x-request-id` to correlate a UI error with server logs.

## Verification before release

```bash
./scripts/verify.sh
```

It must pass typecheck, build, Vitest, ASP.NET host checks, PHP, .NET and Python suites. A passing unit suite does not prove external provider connectivity; state that separately. Hugging Face OAuth is tested against a local mock authorization/token/profile server, not a real Hugging Face account, unless credentials are supplied and the flow is exercised manually.
