# Contributing to HacingHub

Thanks for helping improve HacingHub. This guide covers the local workflow, the quality bar and the areas where changes need extra care.

## Before you start

- Search existing issues and pull requests before opening a new one.
- Use the issue templates for bugs and feature requests.
- Report security vulnerabilities privately according to [SECURITY.md](SECURITY.md). Do not open a public issue for a vulnerability.
- Keep changes focused. A pull request should solve one problem and include the tests and documentation it needs.

## Development setup

Prerequisites: Node.js 22.5+, Python 3.11+, PHP 8.2+ with cURL, and the .NET 8 SDK.

```bash
npm install
python3 -m venv services/ai-worker/.venv
services/ai-worker/.venv/bin/pip install \
  -r services/ai-worker/requirements.txt \
  -r services/ai-worker/requirements-dev.txt
npm run dev
```

The development stack builds the React app, serves it through ASP.NET Core on port 12001, and starts Vite hot reload on port 12003. API, worker, gateway and policy logs are prefixed by service.

## Verification

Run the complete suite before opening a pull request:

```bash
./scripts/verify.sh
```

It covers TypeScript typechecking and build, Vitest, ASP.NET host integration, PHP gateway checks, .NET policy tests and Python worker tests. A unit test that mocks a provider is useful, but do not present it as evidence that an external provider works.

## Pull requests

- Branch from `main`; do not push directly to `main`.
- Use a descriptive title and explain what changed and why.
- Include a focused diff. Avoid unrelated formatting or refactors.
- Add or update tests for behavior changes.
- Update documentation when a contract, environment variable, port or setup step changes.
- Include a screenshot for visible UI changes.
- Complete the security notes in the pull request template.

## Architecture and code conventions

Read [docs/architecture.md](docs/architecture.md) and the [ADRs](docs/adr/) first.

- TypeScript is ESM. Use `.js` import specifiers inside `src`.
- Shared request and response contracts live in `packages/shared/src/index.ts`; validate request bodies with the shared Zod schemas.
- Every user-owned query must filter by `user_id`. Never trust a resource id without an ownership check.
- Provider credentials and secrets must stay inside the API process. Never log or return them.
- The ASP.NET host is a web tier and reverse proxy. Keep domain logic in the Fastify API unless an ADR changes that boundary.
- Tool execution must go through the shared runtime so policy, approvals, budgets and audit logging apply.
- Do not add a provider adapter that fabricates usage, cost or latency. Mark estimated values explicitly, as the existing adapters do.
- Keep error messages useful without exposing credentials, raw provider headers or internal paths.

## Extending the platform

### Adding a provider

Add an adapter under `apps/api/src/providers/`, register its kind, normalize streaming, finish reasons and errors, and register models through the provider API. Add contract tests and a fixture when the provider format is non-trivial. Document credentials and endpoint requirements in [docs/providers.md](docs/providers.md).

### Adding a tool

Add the catalog entry, schema, execution path and policy metadata. Decide whether it needs approval, network access or filesystem access. Add tests for denied, approval-required and successful paths. Update the tool documentation or catalog metadata.

### Adding an orchestration strategy

Implement the strategy in the engine, persist task and event records, enforce budgets and timeouts, and expose it through validation. Add a run test that proves task ordering and result consolidation. Update the strategy list in the README if it becomes a supported public option.

### Changing the agent graph model

Graph changes affect persistence, validation, the runtime and the UI editor. Update the C# graph validation contract when the graph shape changes, and keep old saved systems loadable or provide a migration.

## Code of conduct

Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
