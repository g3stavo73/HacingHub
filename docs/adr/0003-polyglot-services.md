# ADR 0003: Polyglot boundaries

Status: accepted

## Context

The product direction includes JavaScript/TypeScript, Python, PHP and C#. Assigning languages arbitrarily would add complexity without solving a problem. Each language has a credible role:

- TypeScript for the reactive UI and the I/O-heavy API.
- Python for numerical and text metrics, and for a resource-limited execution sandbox.
- PHP for provider adapter hosting, matching the ecosystem of many existing integrations.
- C# for a strongly typed policy engine with a separately testable HTTP contract.

## Decision

Keep each sidecar behind a small HTTP contract and test it independently. Do not import one runtime into another. Do not introduce a language solely to satisfy a quota; the boundaries must earn their operational cost.

## Consequences

- Provider wire-format work can be added in PHP without touching the API routing layer.
- Policy tests run without Node, and Python tests run without the API.
- More processes to start and monitor; `scripts/dev.mjs` and `scripts/verify.sh` make this reproducible.
- Contracts must be versioned and documented; [adapter-protocol.md](../adapter-protocol.md) is the first such contract.
