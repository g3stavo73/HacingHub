# Security policy

## Supported versions

Security fixes are applied to the latest `main` branch. Version `0.1.x` is the current supported line.

## Reporting a vulnerability

Do **not** open a public issue for a security problem.

Open a private advisory at:

https://github.com/g3stavo73/HacingHub/security/advisories/new

Include:

- the affected version or commit;
- the component and configuration involved;
- a minimal reproduction or proof of concept;
- the security impact and any prerequisites;
- relevant logs with credentials, tokens and personal data removed.

The maintainers aim to acknowledge a report within three business days and to provide a remediation plan after triage. Please allow time for a fix before public disclosure.

## Security model

- Authentication uses signed bearer tokens and hashed API keys.
- Every user-owned database query is scoped by user id.
- Provider credentials are encrypted with AES-256-GCM using the instance key and are not returned by the API.
- Tool execution passes through policy evaluation, agent allowlists, approval gates, quotas and audit logging.
- `http_fetch` blocks loopback, private, link-local, metadata and unresolved-private destinations by default.
- File tools resolve under a per-user workspace and reject traversal.
- The ASP.NET Core web host serves static assets and proxies only `/api`, `/healthz`, `/readyz` and `/metrics`. It holds no database or provider credentials.
- The PHP gateway and C# policy engine support optional shared secrets through `GATEWAY_TOKEN` and `POLICY_TOKEN`.

## Known limitations

- Storage is single-node SQLite. There is no horizontal worker coordination.
- `python_exec` is a best-effort subprocess sandbox with resource limits. It is not a container or VM boundary and must not be treated as hostile-code isolation.
- Real provider credentials are supplied by the operator. The repository's automated tests use the mock provider and a local mock upstream; passing tests do not prove external provider connectivity.
- The web search tool reports `unavailable` when no Tavily key or SearXNG endpoint is configured. It does not fabricate sources.

## Operational requirements

Production deployments must set `HACINGHUB_JWT_SECRET` and `HACINGHUB_ENCRYPTION_KEY` explicitly. Use TLS at the edge, restrict access to the API and provider gateway, rotate leaked credentials, and back up the database and encryption key separately.
