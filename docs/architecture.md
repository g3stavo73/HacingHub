# Architecture

## Shape

HacingHub is a modular monolith with three sidecar services and an ASP.NET Core web host. The Fastify API owns identity, persistence, request orchestration and all user-facing contracts. The sidecars have narrow jobs and no access to the database.

```text
apps/web (React 19.3.1, Vite build)
   |
   | same-origin HTTP
   v
services/web-host (ASP.NET Core / Kestrel)
   |-- static files, SPA fallback, security headers
   |
   | /api, /healthz, /readyz, /metrics (reverse proxy, streaming)
   v
apps/api (Fastify) -- SQLite WAL
   |        |         |
   |        |         +--> services/policy-engine (C#): tool and graph decisions
   |        +------------> services/ai-worker (Python): metrics, analytics, sandbox
   +---------------------> services/provider-gateway (PHP): external adapters
   |
   +---------------------> provider APIs directly (OpenAI, Anthropic, Gemini, mock)
```

## Why this shape

- Provider I/O, numerical evaluation and policy enforcement have different failure modes and testing tools. Separate processes keep those concerns from leaking into the request layer.
- SQLite with WAL gives transactional persistence without an external database to operate. Repositories are thin SQL helpers, so a later PostgreSQL move does not require rewriting the engines.
- The React client consumes only same-origin URLs. In production the ASP.NET Core host serves `apps/web/dist` and proxies API traffic; Vite's development server proxies the same paths for hot reload.
- The web app has no server-side data access and no provider credentials.
- `apps/cli` is a Node/TypeScript client over the same `/api` contracts. It stores its own credentials in a `0600` config file and adds no domain logic.

## Web host

`services/web-host` is a small ASP.NET Core host, not a second domain API.

- It resolves `apps/web/dist` from `HACINGHUB_WEB_ROOT` or the repository layout and fails at startup when no `index.html` exists.
- It serves hashed assets with immutable caching and the app shell with `no-cache`.
- It adds `X-Content-Type-Options`, frame, referrer and permissions headers.
- It reverse-proxies `/api`, `/healthz`, `/readyz` and `/metrics` to `HACINGHUB_API_ORIGIN`, preserving methods, bodies, headers, status codes and streamed SSE output. A backend outage returns `502` with `backend_unreachable`.
- It exposes `/webhost/health` for host and upstream reachability.

The domain API remains Fastify so the web host has no database credentials, no provider credentials and no agent execution state.

## GitHub App

The platform GitHub App is separate from GitHub sign-in. `apps/api/src/services/githubApp.ts` signs a short-lived RS256 JWT with the app private key, discovers or pins an installation, exchanges the JWT for an installation access token, and caches that token in memory until shortly before expiry. Routes in `src/routes/githubApp.ts` normalize repositories, issues and pull requests; `src/tools/builtin.ts` exposes `github_read` and `github_write` to agents. Writes are disabled by default and `github_write` is approval-gated.

The CLI calls the same routes. No client ever receives the app JWT or installation token.

## API layers

| Path | Responsibility |
| --- | --- |
| `src/routes/` | HTTP contracts, validation, ownership checks, SSE framing |
| `src/services/` | Chat, comparison, model registry, usage, settings, policy client, GitHub OAuth client, GitHub App client |
| `src/providers/` | Adapter interface, vendor adapters, SSE parser, credential context |
| `src/engine/` | Orchestration strategies and custom graph execution |
| `src/tools/` | Tool catalog, calculator, SSRF-safe HTTP, runtime and approvals |
| `src/db/` | SQLite connection, schema migrations, row types |
| `src/security/` | JWT, scrypt passwords, API keys, AES-256-GCM credential vault |

Request flow:

1. `preHandler` resolves a bearer token or `x-api-key` to a user, except public auth, provider-discovery and GitHub OAuth callback routes.
2. The route validates the body with a shared Zod schema.
3. The route reads or writes rows with an explicit `user_id` predicate.
4. Provider-backed work goes through an adapter with a timeout and abort signal.
5. Usage is recorded once per completed model call.
6. Audit events are written for security-relevant mutations.

## Persistence

Tables: `users`, `api_keys`, `settings`, `providers`, `models`, `conversations`, `messages`, `comparisons`, `comparison_responses`, `orchestration_runs`, `orchestration_tasks`, `orchestration_messages`, `orchestration_events`, `team_board_entries`, `agent_systems`, `agent_system_runs`, `agent_steps`, `agent_run_messages`, `tool_invocations`, `approvals`, `usage_records`, `audit_log`.

Conversation context lives outside the main database: each conversation has its own SQLite store file(s) under `<dataDir>/conversations/<userId>/<conversationId>/` (`context-0001.sqlite`, …), 1,000,000 estimated tokens per file with automatic rollover. See [conversation-storage.md](conversation-storage.md).

Migrations are an ordered array in `apps/api/src/db/migrate.ts`; each entry runs inside a transaction and records its version in `_migrations`. Never edit an applied entry. The connection enables WAL, foreign keys and a busy timeout.

JSON is stored as text for provider config, agent graphs, usage and event payloads. That keeps graphs and provider options extensible without schema churn. SQL still owns the fields used for filtering and ownership.

## Provider system

`ProviderAdapter` has four operations: `chat`, `chatStream`, optional `listModels`, and `test`. Adapters normalize:

- content and streamed text deltas;
- usage with an explicit `usageEstimated` flag when the provider does not report it;
- finish reasons;
- errors into `ProviderError` with `auth_failed`, `rate_limited` or `provider_error` and a retryable flag.

The API decides which adapter to build from the provider `kind`. An `external` provider delegates to the PHP gateway using the protocol in [adapter-protocol.md](adapter-protocol.md).

## Chat

`POST /conversations/:id/messages` performs a complete turn. `POST /conversations/:id/messages/stream` writes SSE events (`user`, `delta`, `usage`, `done`, `error`). The thread stores its model, system prompt and parameters. Continuation resends the persisted history. Auto-title uses a clipped prompt after the first exchange. Chat turns are mirrored best-effort into the conversation's per-conversation context store (user message up front, assistant reply on completion; system prompts are never written there) — see [conversation-storage.md](conversation-storage.md).

## Comparison

A comparison fans one prompt out to selected models. Each response has an independent status and is persisted before completion. Latency is measured around the provider call; time-to-first-token is measured when a stream emits its first delta. Token counts are provider-reported or marked estimated. Cost is computed from the registered prices and is zero when prices are unset. Evaluation is delegated to the Python worker and returns deterministic text metrics.

## Orchestration

Strategies:

- `sequential`: each agent receives the previous result.
- `parallel`: agents run independently, then results are merged.
- `coordinator`: the first agent decomposes and assigns work.
- `collaborative`: agents share a transcript.
- `review`: producers draft and a reviewer validates.

The engine creates tasks, emits events, records messages, enforces `maxSteps`, token budget, timeout, tool-call budget and retries, and supports cancellation. Runs execute in the API process and are addressed by `/orchestrations/:id`. Every run's system prompt carries the user's agent behavior settings — team instructions and, for agents with `terminal_exec`, the terminal thinking loop — injected by `agentSystemPrompt`; see [agent-behavior.md](agent-behavior.md). These are prompt instructions, not runtime enforcement. A per-run team board (`team_board_entries`) is exposed through `team_status` / `team_post`, injected as a compact snapshot before each agent step, and returned on both run views; see [team-board.md](team-board.md).

## Custom systems

A custom system stores a graph: topology label, entry agent, agents, edges (`delegate`, `review`, `inform`), limits, max hops, completion condition, failure policy and optional review rounds. Validation rejects duplicate keys, unknown entry agents, dangling edges, invalid cycle traversal and reviewer mismatches. The runtime shares the agent executor and tool runtime with orchestration. Retrieval of one run is `/agent-runs/:id`.

## Tools and policy

Every tool call goes through the same runtime:

1. Resolve the tool, enabled state and the agent-scoped approval.
2. Compute a TypeScript baseline decision.
3. Ask the C# policy engine when configured; both must allow.
4. If approval is required, persist an approval row and return `approval_required`.
5. Execute with a timeout; truncate output; record an invocation, usage and audit event.

The agent tool allowlist is a hard boundary in every permission mode. Denied tools and budgets are hard boundaries too. The mode changes intent, not the boundary.

Direct console invocations are user-authorized and use the full built-in catalog, but still obey enabled state, sensitivity, approval and budget checks.

## Failure handling

- Provider errors become normalized 502 responses; retryability is explicit.
- SSE routes end the stream on abort and clear their timers.
- Comparison and orchestration runs persist `failed` plus an error instead of hanging in `running`.
- Tool calls have timeouts; the Python sandbox has CPU, memory, file-size and file-descriptor limits.
- The policy client falls back to the baseline only when the policy service is unreachable, and records which engine made the decision.
- SQLite transactions cover multi-row state changes such as run reset.

## Extensibility

- Add a provider adapter in `apps/api/src/providers/`, register it in `ADAPTERS`, add the kind to the shared enum and UI.
- Add a tool definition in `apps/api/src/tools/builtin.ts` with schema, sensitivity and handler; the policy engine sees its metadata automatically.
- Add an orchestration strategy in `engine/orchestrator.ts`, extend the shared enum and UI selector.
- Add an external service behind a narrow HTTP contract; keep it out of the database.


## Integrations and execution

The current surface adds two capability layers without splitting the domain API:

- **AI integrations** (`integrations`, `integration_runs`) connect HTTP services, MCP servers, external agents, model gateways and installed CLIs. Each integration belongs to a user, stores encrypted credentials, and exposes named operations. `integration_call` is a high-sensitivity tool that executes one configured operation and records the run.
- **Agent terminal** (`terminal_sessions`, `terminal_commands`) provides a real restricted subprocess per user workspace. It is shared by the Terminal page (under the **More** menu), the `terminal_exec` tool and CLI integrations, and by the IDE (`/ide`), which edits the same workspace in the browser. During a run, `terminal_exec` namespaces the session as `<requested>-<agentKey>`, so each agent has its own cwd and command history while the workspace files stay shared. Execution uses a minimal environment, wall-clock timeout, `prlimit` resource limits on Linux, output caps and a command denylist.

Both layers reuse the existing ownership, audit, approval and tool-policy boundaries. They are not separate services. The provider gateway still handles `external` adapters; direct `huggingface`, `ollama` and `compatible` providers use the OpenAI-compatible adapter inside the API.

```mermaid
flowchart LR
  UI[React workspace] --> API[Fastify API]
  API --> Providers[Provider adapters]
  Providers --> HF[Hugging Face / compatible]
  Providers --> Ollama[Ollama]
  API --> Integrations[Integration service]
  Integrations --> HTTP[HTTP services]
  Integrations --> MCP[MCP servers]
  Integrations --> CLI[CLI operations]
  API --> Terminal[Terminal service]
  Terminal --> Workspace[(Per-user workspace)]
  CLI --> Terminal
  API --> Policy[C# policy engine]
  API --> Approvals[(Approval queue)]
```

The terminal is deliberately described as a restricted subprocess, not a sandbox VM. Replacing it with a container or microVM executor should preserve the session, command and approval contracts.
