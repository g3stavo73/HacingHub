# GitHub App

HacingHub uses a GitHub App for repository, issue and pull-request access. The app is separate from GitHub sign-in:

- **GitHub sign-in** (`HACINGHUB_GITHUB_CLIENT_ID`) authenticates a person and links their GitHub login.
- **GitHub App** (`HACINGHUB_GITHUB_APP_ID` + private key) authenticates the platform to repositories where the app is installed. It is used by the API and by agents through tools.

The app slug is `hacinghub` and its App ID is `6101774`. The public app page is <https://github.com/apps/hacinghub>; installation starts at <https://github.com/apps/hacinghub/installations/new>.

The app is installed on `@g3stavo73` (installation ID `190117065`, all repositories) with permissions **Contents, Issues and Pull requests read/write** and **Metadata read-only**. That installation exists on GitHub, but **no private key has been generated yet**, so the App cannot authenticate: until a key is set on the server, the API reports the App as "not configured" and no live GitHub call is possible. Generating the key and setting it on the server is the remaining step — see [Setup](#setup).

## Current workspace state

The App ID (`6101774`) and installation ID (`190117065`) are the API defaults. Without a private key, the API reports:

```json
{
  "configured": false,
  "slug": "hacinghub",
  "appId": null,
  "installUrl": "https://github.com/apps/hacinghub/installations/new",
  "installations": []
}
```

With the key set, `GET /github/status` reports `configured: true`, the App ID, and the installations the key can reach.

The implementation is complete and tested against a local GitHub API stub that verifies the RS256 app JWT, exchanges it for an installation token and exercises repository, issue, pull request, create-issue and comment calls. A live GitHub call is not claimed until the private key below is supplied.

The app is private, so its settings page requires a signed-in GitHub account with access. The private key cannot be discovered from the public page; copy it from **Settings → Developer settings → GitHub Apps → HacingHub** or from the app's own settings page. Confirm the app id there as well.

## The GitHub App card (Agent Tools → Integrations)

The App has its own card at the top of the **Agent Tools → Integrations** section in the web client (`/tools?section=integrations`), separate from the user-created integrations below it. The card shows:

- a status badge — `configured` or `not configured` (or `no server connected` when the static Pages client has no server);
- the slug, App ID and whether writes are enabled;
- the installations the server can see, with account, installation id, target type and repository selection;
- the App's configured permissions (Contents, Issues, Pull requests read/write; Metadata read-only);
- an **Install the App** link to <https://github.com/apps/hacinghub>;
- a **Test connection** button, with a `test passed` / `test failed` / `never tested` badge.

Like any integration here, the App is only operational after a successful connection test. **Test connection** calls `POST /api/github/test`, which resolves the installation and exchanges the App JWT for an installation access token, returning the installation, the token permissions and its expiry. The button is disabled without a connected server, and the test reports "not configured" until the private key is set — no server means no live App testing, and the static Pages site alone cannot test it.

## Setup

1. Open <https://github.com/apps/hacinghub> while signed in as an account that can manage the app.
2. Copy the **App ID**. For this app it is `6101774`; confirm it in the settings page before using it.
3. Under **Private keys**, generate a key and download the `.pem` file. Store it outside the repository with restrictive permissions (`chmod 600`). **This step has not been done yet — no private key exists for the App.**
4. Install the app at <https://github.com/apps/hacinghub/installations/new>. Choose the account or organization and the repositories HacingHub may access. The app is already installed on `@g3stavo73` (installation `190117065`, all repositories); reinstall only if that installation is removed or the scope changes.
5. Configure the API environment and restart it:

```bash
HACINGHUB_GITHUB_APP_ID=6101774
HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH=/secure/hacinghub-app.pem
HACINGHUB_GITHUB_APP_SLUG=hacinghub

# Optional
HACINGHUB_GITHUB_APP_INSTALLATION_ID=190117065
HACINGHUB_GITHUB_APP_WRITE_ENABLED=0
HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS=0
```

`HACINGHUB_GITHUB_APP_PRIVATE_KEY` may contain the PEM directly, a base64-encoded PEM, or a PEM with `\n` escapes. `_PATH` is preferred for local deployments because it avoids putting the key in process environment.

6. Verify:

```bash
hacinghub github status
hacinghub github installations
hacinghub github repos
```

Or open Agent Tools → Integrations in the web client and use **Test connection** on the GitHub App card.

If `installationId` is omitted, the client lists installations through the app JWT and selects the one matching the repository owner. Set `HACINGHUB_GITHUB_APP_INSTALLATION_ID` to pin a single installation.

## How authentication works

1. The API signs a short-lived RS256 JWT with the app private key (`iss` = app id, 9-minute lifetime, 60-second clock skew).
2. It lists installations with `GET /app/installations` or reads the pinned installation.
3. It exchanges the JWT for an installation access token at `POST /app/installations/{id}/access_tokens`.
4. Installation tokens are cached in memory until 60 seconds before expiry. They are never returned to clients, logged or persisted.
5. Repository, issue and pull-request calls use the installation token.

The private key never leaves the API process. The CLI and browser only see normalized repository, issue and pull-request data.

## API routes

All routes are under `/api` and require authentication.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/github/status` | Configuration, install URL, installations, write state |
| `GET` | `/github/installations` | List app installations |
| `POST` | `/github/test` | Resolve the installation and exchange the App JWT for an installation token; returns the installation, token permissions and expiry. Requires the App to be configured (admin, or any authenticated user when `HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS=1`); answers "not configured" without a private key |
| `GET` | `/github/repos?owner=` | List repositories visible to the installation |
| `GET` | `/github/repos/:owner/:repo/issues?state=&limit=` | List issues, excluding pull requests |
| `GET` | `/github/repos/:owner/:repo/pulls?state=&limit=` | List pull requests |
| `GET` | `/github/repos/:owner/:repo/issues/:number` | Read one issue |
| `POST` | `/github/repos/:owner/:repo/issues` | Create an issue |
| `POST` | `/github/repos/:owner/:repo/issues/:number/comments` | Comment on an issue |

Read routes allow admins, or all authenticated users when `HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS=1`. Write routes additionally require `HACINGHUB_GITHUB_APP_WRITE_ENABLED=1`. Write routes are rate-limited to 10 requests per minute. Repository names are validated as `owner/repo` before they reach the GitHub API.

## Agent tools

Two tools are registered in the built-in catalog:

| Tool | Sensitivity | Approval | Actions |
| --- | --- | --- | --- |
| `github_read` | medium | no | `status`, `repos`, `issues`, `pulls`, `issue` |
| `github_write` | high | yes | `create_issue`, `comment` |

`github_write` is approval-gated by default. The agent cannot enable writes, change the installation or grant itself access. The .NET policy engine and the agent's tool permissions still apply. An administrator may pre-approve the tool for a specific agent through `preApprovedTools`, but the global `HACINGHUB_GITHUB_APP_WRITE_ENABLED` switch remains authoritative.

Example agent invocation through the CLI:

```bash
hacinghub tools invoke github_read --args '{"action":"issues","repo":"my-org/my-repo","state":"open","limit":10}'
hacinghub tools invoke github_write --args '{"action":"comment","repo":"my-org/my-repo","number":42,"body":"Confirmed"}'
```

The second call returns `approval_required` until an administrator approves it with `hacinghub tools approve <id>`.

## Security

- App private keys are read from a file path or environment, never stored in the database.
- Installation tokens are scoped to the installation and expire; they are cached only in process memory.
- Non-admin access is off by default. Writes are off by default.
- The API never exposes the app JWT or installation token in responses or logs.
- GitHub API errors are normalized and truncated; raw upstream responses are not forwarded.
- The CLI prints the install URL when the app is not configured, but it does not invent an installation.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `configured: false` | App id or private key missing | Set both variables and restart the API |
| `Test connection` reports "not configured" / badge stays `never tested` | No private key on the server yet | Generate a private key in the App settings and set `HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH` (or `_PRIVATE_KEY`), then restart the API and test again |
| `Test connection` disabled / card shows `no server connected` | Static Pages client without a server | Connect a HacingHub server first; the test is a live server call and cannot run from the static site alone |
| `The GitHub App is not installed` | App not installed on the account | Open the install URL and install it |
| `The GitHub App is not installed on <owner>` | Installation exists elsewhere | Install on that owner or pin the right installation |
| `GitHub API 401` | Invalid or expired app key | Regenerate the private key and update the path |
| `GitHub API 403` | Installation lacks repository permission | Grant the repository to the installation |
| `GitHub App writes are disabled` | Write switch off | Set `HACINGHUB_GITHUB_APP_WRITE_ENABLED=1` |
| `Admin role required` | Non-admin user | Use an admin account or set `HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS=1` |

## Tests

`apps/api/test/github-app.test.ts` starts a local HTTP server that acts as the GitHub API. It verifies:

- RS256 app JWT structure and signature;
- installation discovery and installation-token exchange;
- token caching until expiry;
- repository, issue, pull and single-issue reads;
- pull requests are excluded from issue listings;
- write blocking while disabled and issue/comment creation when enabled;
- admin-only access and non-admin installation hiding;
- `github_read` and approval-gated `github_write` tool execution;
- malformed repository rejection.

These tests prove the contract and token flow against a controlled GitHub-compatible server. They do not prove connectivity to github.com; that requires the credentials and installation described above.
