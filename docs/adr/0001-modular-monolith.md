# ADR 0001: Modular monolith with narrow sidecars

Status: accepted

## Context

The platform needs provider integration, persistence, multi-agent execution, tool policy and a web UI. A full microservice split would multiply deployment and tracing work before there is a scaling need. A single-language monolith would force numerical evaluation, provider wire formats and policy logic into the Node process.

## Decision

Use one Fastify API as the system of record and request orchestrator, with three sidecars that have narrow HTTP contracts:

- Python for deterministic metrics, analytics and sandboxed execution.
- PHP for external provider adapters.
- .NET for tool and graph policy.

The API owns the database and all user-facing contracts. Sidecars do not access SQLite.

## Consequences

- One deployable API, simple local development, and transactional state changes.
- Language-specific tests and independent replacement of sidecars.
- Extra network hops and failure modes; the policy client must degrade safely.
- Horizontal scaling needs a queue and a shared database later. That is a deliberate deferred cost, not a hidden capability.
