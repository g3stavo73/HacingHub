# Agent guide

## Commands

```bash
npm install
npm run dev                 # ASP.NET web host, Vite HMR, API, Python worker, PHP gateway, C# policy engine
npm run typecheck
npm run build
npx vitest run              # API integration and frontend unit tests
./scripts/verify.sh         # all language suites
```

Service-local tests:

```bash
cd services/ai-worker && .venv/bin/python -m pytest -q
php services/provider-gateway/tests/run.php
dotnet test services/policy-engine/tests/HacingHub.PolicyEngine.Tests.csproj --nologo
node scripts/verify-webhost.mjs
```

The ASP.NET web host serves `apps/web/dist`; rebuild the web workspace before testing it after UI changes. `npm run dev` does that rebuild before starting the host. Vite stays on port 12003 for hot reload and proxies `/api`; the ASP.NET host owns port 12001.

## Conventions

- TypeScript is ESM with `.js` import specifiers inside `src`. Keep shared API types in `packages/shared/src/index.ts` and validate request bodies with the Zod schemas there.
- Every user-owned query must filter by `user_id`. Do not add a route that trusts an id without an ownership check.
- The API runs from `apps/api/src`; `npm run dev -w @hacinghub/api` uses `tsx watch`. The running production-style process uses `apps/api/dist/server.js`, so rebuild after changes before restarting it.
- New migrations are appended to the `MIGRATIONS` array in `apps/api/src/db/migrate.ts`; never edit an already-applied migration.
- Streaming routes use SSE and hijack the reply. Non-streaming equivalents are kept for tests and simple clients.
- Background comparison/orchestration/agent runs are started in-process. Tests must poll the read endpoint rather than assuming a response is complete when the POST returns.
- Agent run retrieval is `GET /api/agent-runs/:id`; the nested list is `GET /api/agent-systems/:id/runs`. Tool history is `GET /api/tool-invocations`, not `/api/tools/invocations`.
- Tool file access is rooted at `<dataDir>/workspace/<userId>`, not `workspaces`.
- A direct tool invocation that requires approval stores its full arguments. Approving it executes the tool and returns `{ approval, execution }`; agent-run approvals only record the decision.
- Do not present mock-provider output or deterministic metrics as real external model measurements. Use the `usageEstimated`/`estimated` flags already in the contracts.

## Layout

- `apps/api/src/providers/` — adapters and streaming normalization.
- `apps/api/src/services/` — chat, comparison, models, policy, settings, usage.
- `apps/api/src/engine/` — orchestration and custom graph runtimes.
- `apps/api/src/tools/` — catalog, calculator, SSRF-safe fetch, runtime/approval logic.
- `apps/web/src/pages/` — one page per experience plus tools, usage, settings.
- `services/web-host/` — ASP.NET Core static host, SPA fallback and streaming API proxy.
- `packages/shared/` — contracts shared by API and web.
- `services/` — Python, PHP and .NET processes.

## Quality bar

Run typecheck, the production build and all tests before declaring work complete. Add an integration test for any API behavior change. Do not claim a provider or platform was runtime-verified without evidence.
