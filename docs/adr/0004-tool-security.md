# ADR 0004: Defense in depth for tool execution

Status: accepted

## Context

Agents can call tools that read files, make HTTP requests and execute Python. Prompt injection and provider compromise are realistic. A single client-side check or a single policy service is not enough.

## Decision

Apply layered controls:

1. The agent tool allowlist is a hard boundary in every permission mode.
2. Denied tools, disabled tools and call budgets are checked in both the TypeScript baseline and the .NET policy engine.
3. Sensitive tools require an explicit, argument-bound approval row; approvals are scoped to user, run, agent and tool.
4. File tools resolve under a per-user workspace and reject traversal.
5. `http_fetch` blocks private/metadata addresses and rechecks resolution.
6. `python_exec` runs in a resource-limited subprocess on the Python worker.
7. Every invocation and decision is recorded for audit, with truncated output.

## Consequences

- An agent cannot widen its own permissions through the model or the request payload.
- A compromised policy service cannot silently widen permissions; both engines must allow.
- Approvals are explicit but add user friction for sensitive calls, which is the intended trade-off.
- The Python sandbox is best-effort, not a container. Hostile multi-tenant code requires stronger isolation.
- Replay of an approved direct invocation is possible only with identical arguments; a different argument set needs a new approval.
