# ADR 0002: SQLite with WAL for initial persistence

Status: accepted

## Context

The product needs durable users, credentials, conversations, runs, approvals, usage and audit data. The expected initial deployment is a single host. Operation complexity should stay low while contracts remain portable.

## Decision

Use SQLite in WAL mode with foreign keys, a busy timeout and ordered SQL migrations. Access it through a small typed wrapper. Store extensible structures (provider config, agent graphs, event payloads) as JSON text, but keep ownership and filter columns relational.

## Consequences

- Transactional local persistence with no external service.
- Simple backup and local test databases.
- JSON fields are validated at write time by Zod and read with typed parsers.
- No horizontal writers. Multi-instance deployment will require PostgreSQL or a single-writer topology.
- Analytics queries are simple SQL; heavy reporting may later move to a read model.
