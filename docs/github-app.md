# GitHub App

HacingHub uses a GitHub App for repository, issue and pull-request access. The app is separate from GitHub sign-in:

- **GitHub sign-in** (`HACINGHUB_GITHUB_CLIENT_ID`) authenticates a person and links their GitHub login.
- **GitHub App** (`HACINGHUB_GITHUB_APP_ID` + private key) authenticates the platform to repositories where the app is installed. It is used by the API and by agents through tools.

The app slug is `hacinghub`. The public app page is <https://github.com/apps/hacinghub>; installation starts at <https://github.com/apps/hacinghub/installations/new>.

## Current workspace state

The app was located on GitHub. The public app page reports app id `1401488693436528`, but this workspace does not have the private key or an installation id, and no installation is configured for this workspace. The API therefore reports:

```json
{
  "configured": false,
  "slug": "hacinghub",
  "installUrl": "https://github.com/apps/hacinghub/installations/new",
  "installations": []
}
```

The implementation is complete and tested against a local GitHub API stub that verifies the RS256 app JWT, exchanges it for an installation token and exercises repository, issue, pull request, create-issue and comment calls. A live GitHub call is not claimed until the credentials below are supplied and an installation exists.

The app is private, so its settings page requires a signed-in GitHub account with access. The private key cannot be discovered from the public page; copy it from **Settings → Developer settings → GitHub Apps → HacingHub** or from the app's own settings page. Confirm the app id there as well.

## Setup

1. Open <https://github.com/apps/hacinghub> while signed in as an account that can manage the app.
2. Copy the **App ID**. The public page for this app reports `1401488693436528`; confirm it in the settings page before using it.
3. Under **Private keys**, generate a key and download the `.pem` file. Store it outside the repository with restrictive permissions (`chmod 600`).
4. Install the app at <https://github.com/apps/hacinghub/installations/new>. Choose the account or organization and the repositories HacingHub may access.
5. Configure the API environment and restart it:

```bash
HACINGHUB_GITHUB_APP_ID=1401488693436528
HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH=/secure/hacinghub-app.pem
HACINGHUB_GITHUB_APP_SLUG=hacinghub

# Optional
HACINGHUB_GITHUB_APP_INSTALLATION_ID=12345678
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
