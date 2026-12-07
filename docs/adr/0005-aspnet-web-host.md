# 0005 — ASP.NET Core web host with a React 19.3.1 client

- Status: accepted
- Date: 2026-12-07

## Context

The product needs a JavaScript React client and an ASP.NET web tier. The existing Fastify service already owns authentication, persistence, provider adapters and agent execution, and its HTTP contracts are covered by tests. Reimplementing those domains in C# would duplicate security-sensitive logic and invalidate the verified behavior.

The browser also needs streaming responses, SPA routing and a stable same-origin API surface. Exposing Fastify directly to the browser would split origins and require CORS configuration for every deployment.

## Decision

- Pin the client to React and React DOM `19.3.1` with a Vite build.
- Add `services/web-host`, an ASP.NET Core 8 / Kestrel process, as the web tier.
- The web host serves `apps/web/dist`, provides SPA fallback, sets security and cache headers, and reverse-proxies `/api`, `/healthz`, `/readyz` and `/metrics` to the Fastify API.
- The proxy streams responses instead of buffering, so SSE deltas reach the browser without delay. It preserves request methods, bodies, headers, status codes and response headers, while dropping hop-by-hop headers.
- `/webhost/health` reports host status and upstream reachability. An unreachable API produces a structured `502 backend_unreachable` response.
- Vite keeps a hot-reload server for development and proxies the same API paths. The ASP.NET host serves the last completed build at the main web port.

The Fastify API remains the domain service. The web host has no database access, no provider credentials and no agent execution state.

## Consequences

- One same-origin entry point for the browser; Vite and ASP.NET do not need different client code.
- The security and caching policy for static delivery lives in one place.
- Production needs a web build before the host starts. The host fails fast with an actionable message when `apps/web/dist/index.html` is missing.
- The host adds a process to the development and deployment topology. It is stateless and can be scaled independently of the API.
- The solution deliberately does not pretend the ASP.NET tier replaces the Fastify domain API. A future domain migration would be a separate decision with its own compatibility plan.

## Alternatives considered

- **Reimplement the API in ASP.NET now.** Rejected: it duplicates 2,800 lines of tested domain logic, provider adapters, SSE framing and agent runtimes, and creates a high-risk period with two sources of truth.
- **Serve static files from Fastify only.** Rejected: it does not provide the requested ASP.NET web tier and mixes static delivery with domain API concerns.
- **Buffer API responses in the ASP.NET proxy.** Rejected: it would break streaming latency and time-to-first-token measurements.
- **Use a separate origin for the API.** Rejected: it adds CORS and credential-handling complexity for no product benefit.

## Verification

`scripts/verify-webhost.mjs` builds the host, starts a stub upstream, and checks static delivery, cache headers, SPA fallback, request forwarding, status propagation, SSE streaming, health and the 502 outage path. `./scripts/verify.sh` runs it with the other language suites.
