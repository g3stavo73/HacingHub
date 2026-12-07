# Authentication

HacingHub supports password accounts, hashed API keys and optional GitHub sign-in.

## Password accounts

`POST /api/auth/register` creates a local account and `POST /api/auth/login` returns a signed bearer token. The first account on an empty instance becomes `admin`. Sessions are bearer tokens signed by the instance JWT secret; the browser stores the token in local storage and sends it as `Authorization: Bearer <token>`.

API keys are prefixed, stored as SHA-256 hashes, can be revoked, and are accepted through `x-api-key` for automation.

## GitHub sign-in

GitHub sign-in is optional. When `HACINGHUB_GITHUB_CLIENT_ID` and `HACINGHUB_GITHUB_CLIENT_SECRET` are set, the login page shows **Continue with GitHub** and authenticated users can connect GitHub from **Settings → Account**.

### Create the GitHub App

1. In GitHub, open **Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Set **Homepage URL** to the public HacingHub address.
3. Under **Identifying and authorizing users**, set **Callback URL** to:
   `https://your-hacinghub.example.com/api/auth/github/callback`
4. Enable user authorization. HacingHub only needs the `read:user` and `user:email` scopes.
5. Generate a **Client secret**.
6. Add the same web origin to `HACINGHUB_CORS_ORIGINS` so the browser can call the API. For the included Pages client that is `https://g3stavo73.github.io`.

A GitHub App may be used with the standard OAuth authorization-code flow. HacingHub does not need installation access to repositories; only the user identity and verified email.

### Configure the API

```bash
HACINGHUB_PUBLIC_URL=https://your-hacinghub.example.com
HACINGHUB_GITHUB_CLIENT_ID=Iv1.abc123
HACINGHUB_GITHUB_CLIENT_SECRET=replace-me
# Optional when the callback is not under HACINGHUB_PUBLIC_URL.
# HACINGHUB_GITHUB_CALLBACK_URL=https://your-hacinghub.example.com/api/auth/github/callback
# HACINGHUB_GITHUB_SCOPES=read:user user:email
```

`HACINGHUB_PUBLIC_URL` is only used to derive the default callback URL. Behind a reverse proxy, set it to the external HTTPS origin. If only one of the client id or secret is present, the API refuses to start instead of silently disabling GitHub.

### Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/auth/providers` | Public list of enabled sign-in methods |
| `POST` | `/api/auth/github/start` | Create state and return the GitHub authorization URL |
| `GET` | `/api/auth/github/callback` | Validate state, exchange the GitHub code and redirect back |
| `POST` | `/api/auth/github/exchange` | Exchange a one-time HacingHub code for a session token |
| `POST` | `/api/auth/github/link` | Start linking GitHub to the authenticated account |
| `DELETE` | `/api/auth/github/link` | Disconnect GitHub from an account that also has a password |

### Flow

1. The client creates a random browser binding, stores it in `sessionStorage`, asks for a redirect URL limited to configured origins and receives a GitHub authorization URL.
2. The API stores a random state for 10 minutes, hashed with SHA-256, together with the redirect and purpose.
3. GitHub returns to the callback. The state is consumed once, then the API exchanges the GitHub code server-side.
4. HacingHub reads `/user` and `/user/emails`, requires a verified email, finds or creates the account and redirects to the client with a one-time code.
5. The client exchanges that code within 60 seconds, presenting the same browser binding. The code and binding hash are stored at rest, the code can be used once, and a code opened in another browser cannot be exchanged. The resulting token is the normal HacingHub bearer token.

The callback never places a HacingHub session token in a URL. GitHub's access token stays in the API process and is not persisted.

### Account rules

- A returning GitHub identity matches `users.github_id`.
- A first GitHub sign-in creates an account from the primary verified GitHub email.
- If an existing account already uses that email, HacingHub does **not** merge automatically. The user signs in to the existing account and connects GitHub from Settings. This prevents an attacker who pre-registered an email from receiving the victim's GitHub login.
- Linking fails if the GitHub identity is already connected to another HacingHub account.
- OAuth-only accounts store a marker in `password_hash`; password login always fails for them, and they cannot disconnect GitHub because that would lock them out.

### Security properties

- OAuth state and one-time codes are stored as SHA-256 hashes, expire, and are consumed atomically. A random browser binding stored in `sessionStorage` prevents an attacker from completing a login-CSRF flow in another browser.
- Redirect origins are checked against `HACINGHUB_CORS_ORIGINS` plus the API's own origin.
- GitHub tokens are exchanged with the client secret over HTTPS and never returned to the browser.
- Email is accepted only when GitHub marks it verified.
- Authentication attempts and failures are written to `audit_log` without tokens or authorization codes.

### Verification status

The flow is covered by API tests with a controlled GitHub upstream, including state replay, one-time exchange codes, redirect allowlisting, email collisions, account linking and upstream failure handling. A live GitHub App authorization requires credentials and was not exercised in this repository; configure the app and use a test account to confirm your deployment.


## Hugging Face AI-account sign-in

Hugging Face can authenticate a user and connect the same account for inference in one flow:

1. `POST /api/auth/huggingface/start` is public. It creates a single-use state, a PKCE verifier and a random browser binding, then returns the authorize URL.
2. The browser goes to the configured authorize endpoint, default `https://huggingface.co/oauth/authorize`, with the configured scopes, default `openid profile email inference-api`.
3. `GET /api/auth/huggingface/callback` consumes the state, exchanges the code, reads `/oauth/userinfo` and requires a verified email.
4. The callback finds or creates the local user, links the provider identity in `oauth_identities`, records `users.huggingface_login`, encrypts the access and refresh tokens and upserts the user's Hugging Face provider.
5. The callback redirects to the client with a one-time `hf_code`. `POST /api/auth/huggingface/exchange` consumes it within 60 seconds with the same browser binding and returns the normal HacingHub session.

A returning Hugging Face identity matches `oauth_identities(provider, provider_user_id)`. A first sign-in creates an account from the verified email. If an existing account already uses that email, HacingHub does **not** merge automatically; the user signs in to the existing account and connects Hugging Face from Providers. This prevents an attacker who pre-registered an email from receiving the victim's Hugging Face login.

The same callback URL is used by the AI-account flow and the provider-connection flow. Register `HACINGHUB_HF_CALLBACK_URL`, default `<public URL>/api/auth/huggingface/callback`, in the Hugging Face application.

### Provider connection without sign-in

`POST /api/providers/oauth/huggingface/start` requires an authenticated session. It creates a single-use state and PKCE verifier, sends the browser through the same authorize endpoint, and `GET /api/providers/oauth/huggingface/callback` upserts the user's provider without issuing a new HacingHub session. This is the path for adding Hugging Face to an account that already signed in with a password, Firebase or GitHub.

Access and refresh tokens are encrypted. The provider list exposes the account label and expiry, never the token. Before a model request, an access token within two minutes of expiry is refreshed. A refresh failure becomes `auth_failed` and the user reconnects the account.

Required configuration: `HACINGHUB_HF_CLIENT_ID`, optionally `HACINGHUB_HF_CLIENT_SECRET`, `HACINGHUB_HF_CALLBACK_URL` and `HACINGHUB_HF_SCOPES`. Without a client id the capability endpoint reports Hugging Face disabled, the start routes return 503 and the login page hides the option.

### Verification status

The AI-account flow is covered by API tests with a controlled Hugging Face token and userinfo upstream, including browser binding, replay rejection and email-collision handling. A live Hugging Face consent screen requires a registered application and was not exercised in this repository; the UI flow was also exercised end-to-end against the controlled upstream, not against Hugging Face production.
