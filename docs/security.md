# Security

## Threat model

Assets: provider and integration credentials, user conversations and files, agent systems, API keys, terminal output, usage records, and the host running tool code.

Adversaries considered: a malicious authenticated user, a compromised provider response, a malicious URL passed to `http_fetch`, a prompt-injected agent attempting to call tools or read another user's data, and an unauthenticated network client.

Out of scope: a compromised host, a malicious operator with database access, and container-escape resistance for `python_exec`.

## Authentication and sessions

- Passwords are hashed with scrypt and verified in constant-time by the password module.
- Sessions are HS256 JWTs signed with the instance secret, issuer `hacinghub`, 12-hour expiry.
- API keys have the form `hh_<8 hex>_<secret>`. Only a SHA-256 hash and prefix are stored; the raw key is returned once on creation.
- The first registered account becomes `admin`; later accounts are `user`.
- Public routes are limited to register, login, Firebase login (`/api/auth/firebase`), provider discovery, GitHub start/callback, the one-time GitHub code exchange, Hugging Face AI-account start/callback/exchange and the Hugging Face provider callback. All other `/api/*` routes require a session or API key.
- GitHub sign-in stores only the GitHub numeric id, login and avatar URL. The GitHub access token is exchanged server-side and discarded. OAuth state and HacingHub one-time codes are hashed, time-limited and consumed atomically, and the exchange requires a random browser binding so a callback link cannot log a victim into an attacker's account. Only verified GitHub emails are accepted, and matching emails are not auto-linked to password accounts.
- Social sign-in (Google, Microsoft, GitHub) goes through Firebase Authentication for project `hacinghub` — all three providers are enabled in the Firebase console. The frontend signs in with the Firebase JS SDK first; it does not need a server to do that. When a server is configured, it then exchanges the Firebase ID token at `POST /api/auth/firebase`, which verifies the RS256 signature against Google's JWKS for `securetoken.google.com/hacinghub`, pins issuer and audience to the project, requires a verified email and a `google.com`, `microsoft.com` or `github.com` sign-in provider, then links the identity in `oauth_identities` (or creates a local user) and issues the same HacingHub JWT as password login. Without a server, no exchange happens and the user lands on home in a "no server connected yet" state showing only the Firebase account, with a connect card to enter the server address once; platform data is honestly absent there, never faked — except the dashboard hero composer, which runs as a labeled in-browser demo (canned replies, `localStorage` only, no model, nothing sent anywhere). The server origin resolves as: address saved in the browser first, then the `VITE_HACINGHUB_API_URL` build-time default, then same-origin `/api` for the non-standalone web-host build. Social-only users have a NULL `password_hash` and cannot sign in with a password. The home page shows the social provider and avatar only when the Firebase SDK reports them for the current session; a local email/password login has no Firebase user, so it shows the HacingHub account with no social provider. Logout signs out of Firebase as well, and a stale/expired HacingHub session also clears the Firebase session, so a later visit cannot silently re-authenticate as the previous account. The Firebase web config (`VITE_FIREBASE_*`) is public client configuration, not a secret; provider client secrets stay in the Firebase console and are never stored in this repo. The deployment domain must be listed under Firebase Authentication > Settings > Authorized domains, otherwise sign-in fails with `auth/unauthorized-domain`. Hugging Face AI-account sign-in is a separate server-side OAuth 2.0 + PKCE flow at `/api/auth/huggingface/start`, callback and exchange. The callback verifies a verified email, links or creates the local user through `oauth_identities`, stores the encrypted access and refresh token in a Hugging Face provider, and redirects with a one-time code bound to the browser's sessionStorage binding. A live end-to-end social login still needs a manual click-through test, because no automated test can complete a provider consent screen.
- Auth endpoints have stricter per-route rate limits; the global default is 300 requests per minute per user/IP.

## Authorization and isolation

Every user-owned query includes `WHERE user_id = ?`. Cross-user reads return 404 rather than leaking existence. Tests cover cross-user provider and conversation access. Admin role does not bypass resource ownership in the current routes.

## Credentials

- GitHub App private keys are read from `HACINGHUB_GITHUB_APP_PRIVATE_KEY` or `_PATH` and are never stored in SQLite. App JWTs and installation tokens stay in the API process; installation tokens are cached only in memory until shortly before expiry and are never returned by an API response.
- Provider and integration credentials are encrypted with AES-256-GCM using a 32-byte instance key. The payload includes a version, random 96-bit IV and authentication tag. Hugging Face access and refresh tokens use the same store; access tokens refresh server-side and are never returned.
- The API returns only `hasCredential` and a masked hint. It never returns plaintext credentials.
- Production refuses to start without `HACINGHUB_JWT_SECRET` and `HACINGHUB_ENCRYPTION_KEY`. Development generates `data/secrets.json` with mode `0600`.
- Secrets are redacted from Fastify logs.

## Tool authorization

Two engines compute a decision:

- TypeScript baseline: enabled state, denied list, agent allowlist, budget, approval requirement.
- C# `dotnet-policy-v1`: the same boundary plus high-sensitivity escalation.

Both must allow. The agent allowlist is enforced in all three permission modes; `agent_decides` and `hybrid` do not widen it. An agent cannot add tools to its own spec, change its mode, or clear the denied list.

Sensitive tools require an explicit approval row keyed by user, run, agent, tool and a stable hash of arguments. A denial blocks the call and a new attempt needs a new approval. Approving a direct console invocation executes that invocation and returns the execution result. Approving an agent-run call records authorization for the run; it does not silently start a new run.

Budgets are enforced before execution. Tool output is truncated before persistence and delivery.

## Tool-specific controls

| Tool | Control |
| --- | --- |
| `http_fetch` | Only http/https. Blocks localhost, `.local`, cloud metadata hosts, private/link-local/loopback IPs (including IPv4-mapped IPv6 literals), and hosts resolving to private addresses. Response size is capped. |
| `file_read` / `file_write` / `file_search` | Resolve under `<dataDir>/workspace/<userId>`; traversal and symlink escapes outside the root are rejected. The IDE (`/ide`) uses the same boundary for the signed-in user's own edits, which need no approval; agents can only write through the approval-gated `file_write` tool, never through the IDE endpoints. |
| `python_exec` | Delegated to the Python worker, which runs a subprocess with CPU, address-space, file-size and descriptor limits, a wall-clock timeout, and captured output limits. |
| `terminal_exec` | Runs in a per-user `0700` workspace subprocess with a minimal environment, wall-clock timeout, CPU/address-space/descriptor limits, output caps, process-group kill and a command denylist. It runs as the API process user, so absolute paths are not confined; it is not a container or VM boundary. |
| `integration_call` | Invokes only a user-configured operation on a user-owned integration. HTTP paths must stay on the configured origin. CLI operations pass through `terminal_exec`. MCP calls use the configured endpoint. |
| `web_search` | Requires a configured Tavily key or SearXNG endpoint. Without configuration it returns `unavailable`; it does not fabricate sources. |
| `data_analyze` | Delegated to the Python worker; input size and operation are validated. |
| `github_read` | Admin-only by default (`HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS=1` widens it). Uses the platform installation token; repository names are validated before the GitHub call. |
| `github_write` | High sensitivity and approval-gated. Also requires `HACINGHUB_GITHUB_APP_WRITE_ENABLED=1`; an agent cannot change that switch or the installation. |

## Network and API hardening

- Body size is capped at 2 MB by default.
- CORS defaults to the local web origins (`localhost:12001`, `127.0.0.1:12001`), which is the ASP.NET Core host. Vite runs on port 12003 and proxies `/api`, so it does not need direct CORS access. Set `HACINGHUB_CORS_ORIGINS` explicitly for any other deployment.
- The ASP.NET Core web host adds `x-content-type-options`, `x-frame-options: DENY`, `referrer-policy`, `permissions-policy`, immutable caching for hashed assets and `no-cache` for the shell. It proxies only `/api`, `/healthz`, `/readyz` and `/metrics`; it holds no credentials or database handles.
- Responses set `x-content-type-options: nosniff`, `referrer-policy: no-referrer` and a request id.
- Provider errors expose a normalized message, not credentials or raw headers.
- The PHP gateway has an optional `GATEWAY_TOKEN`; the C# policy engine has an optional `POLICY_TOKEN`.

## Audit and observability

`audit_log` records authentication, provider/model changes, conversation and run creation, approvals, tool decisions and settings changes. `/metrics` exposes request counts, durations, tool invocation counts and provider metrics. `/healthz` and `/readyz` expose liveness and database readiness. UI service chips poll `/api/platform/services`.

## Known gaps

- `python_exec` and `terminal_exec` are local subprocess sandboxes, not containers or VMs. The terminal blocks privileged patterns but is not a hardened multi-tenant boundary and can read files available to the API process user. Do not run untrusted code from hostile users without an external isolation layer.
- Integration execution is synchronous and in-process. There is no per-integration circuit breaker, retry queue or network egress policy beyond origin pinning and the terminal environment.
- SQLite and in-process runs assume a single API instance. There is no distributed lock, queue or per-tenant encryption key.
- No email verification, password reset or MFA.
- Per-conversation context stores are isolated per user at the API level but are not encrypted per user on disk; anyone with read access to the server's data dir can read them, like the main database.
- No per-route response caching or provider circuit breaker; outages surface as normalized errors and retry hints.
- The mock provider is deterministic and local; it is not evidence that an external provider integration works.
- The GitHub App is implemented and tested against a controlled GitHub-compatible server, but this workspace has only the public app slug. Live installation-token calls require the app id, private key and an installation copied from GitHub settings; none are present, so no live GitHub connectivity is claimed.
