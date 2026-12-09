# Providers

## Supported kinds

| Kind | Transport | Default base URL | Credential |
| --- | --- | --- | --- |
| `openai` | OpenAI-compatible `/chat/completions` and `/models` | `https://api.openai.com/v1` | Bearer API key |
| `anthropic` | Messages API with SSE | `https://api.anthropic.com` | `x-api-key` |
| `gemini` | `generateContent` / `streamGenerateContent` | `https://generativelanguage.googleapis.com` | API key query parameter |
| `huggingface` | OpenAI-compatible router `/chat/completions` and `/models` | `https://router.huggingface.co/v1` | HF token or account OAuth |
| `groq` | OpenAI-compatible | `https://api.groq.com/openai/v1` | Bearer API key |
| `mistral` | OpenAI-compatible | `https://api.mistral.ai/v1` | Bearer API key |
| `deepseek` | OpenAI-compatible | `https://api.deepseek.com/v1` | Bearer API key |
| `openrouter` | OpenAI-compatible | `https://openrouter.ai/api/v1` | Bearer API key |
| `xai` | OpenAI-compatible | `https://api.x.ai/v1` | Bearer API key |
| `together` | OpenAI-compatible | `https://api.together.xyz/v1` | Bearer API key |
| `fireworks` | OpenAI-compatible | `https://api.fireworks.ai/inference/v1` | Bearer API key |
| `perplexity` | OpenAI-compatible chat endpoint | `https://api.perplexity.ai` | Bearer API key |
| `qwen` | OpenAI-compatible DashScope endpoint | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | Bearer API key |
| `moonshot` | OpenAI-compatible | `https://api.moonshot.ai/v1` | Bearer API key |
| `cerebras` | OpenAI-compatible | `https://api.cerebras.ai/v1` | Bearer API key |
| `cohere` | OpenAI-compatible compatibility API | `https://api.cohere.ai/compatibility/v1` | Bearer API key |
| `ollama` | OpenAI-compatible `/chat/completions` and `/models` | `http://127.0.0.1:11434/v1` | none |
| `compatible` | OpenAI-compatible `/chat/completions` and `/models` | required | optional bearer key |
| `mock` | Deterministic local generator | `mock://local` | none |
| `external` | Adapter protocol v1 over HTTP | configured adapter host | optional gateway token |

Register a provider in **Providers**, add models with their context window, output limit, prices and capabilities, then enable it. Models are the unit selected by chat, comparison and agents.

## Default models (no key needed)

Every account starts with two providers and nine models, no API key or sign-in required:

| Provider | Models | How it works |
| --- | --- | --- |
| **HacingHub Demo** (`mock`) | `demo-general` (general), `demo-coder` (coding) | Deterministic canned responses, never touches the network. Answers state they are not real model output and token counts are estimates (`usageEstimated: true`). `demo-general` is the default model until you pick another. |
| **Local Ollama** (`ollama`) | `llama3.2:3b`, `qwen2.5-coder:1.5b`, plus small defaults `llama3.2:1b`, `qwen2.5:1.5b`, `qwen2.5-coder:0.5b`, `gemma2:2b` and `tinyllama:1.1b` | Suggested models only. They work when Ollama runs on the same computer as the HacingHub API server (`http://127.0.0.1:11434/v1` is the server's loopback) with those models pulled (`ollama pull <model>`). No model weights are bundled. The smaller models use less memory and download faster, with lower output quality. On the hosted Pages site the API server is not your computer, so a local Ollama is unreachable there — run HacingHub locally or use the desktop build to reach your own Ollama. |

Deleting a seeded provider does not resurrect it. Mock model discovery returns the demo catalog, so "Discover models" works for the demo provider.

## The Providers page

The **Providers** page groups providers by status so the next step is always obvious:

- **Grouped by status** — Connected, Needs setup, Not tested yet, Unavailable — with counts, so ready providers and ones needing attention are never mixed.
- **One clear setup action per provider** — adding a provider is a guided 3-step flow (pick provider → credential → register, test and done), with plain-language guidance about what each field is for and what the provider needs (for example, that hosted providers need an API key, while local Ollama needs none).
- **Plain-language status** — each provider shows whether it is enabled, whether it has a credential, and what is missing, instead of raw API states. A provider detail view shows Connection, Models, Usage (real usage from the last 30 days when the server has it) and Advanced sections.

Provider health checks and connection tests are real requests to the configured endpoint and need a connected HacingHub server: the static Pages site alone cannot test a provider, and a provider that was never tested is shown as such and must not be treated as working. A health check reports latency and a normalized detail; it does not spend tokens.

That "needs a server" rule is only about providers. With no server connected, the dashboard hero composer still works as a labeled in-browser demo — canned replies in this browser only, no model runs — so the composer can be tried before any provider is configured. Real models always need a server connection.

## Connection methods

`authMethod` is stored per provider:

| Method | Use |
| --- | --- |
| `api_key` | Encrypted bearer token or provider-specific key |
| `oauth` | A connected account, currently Hugging Face; access tokens refresh automatically before expiry |
| `none` | Local Ollama, mock and unauthenticated compatible endpoints |

Creating a provider with `authMethod: "oauth"` through `POST /providers` is rejected. Use the account connection flow instead:

1. `POST /api/providers/oauth/huggingface/start` with an allowed `redirect`.
2. The browser goes to Hugging Face with PKCE and a single-use state.
3. `GET /api/providers/oauth/huggingface/callback` exchanges the code, reads the profile and upserts one Hugging Face provider for the user. With the default callback URL, `/api/auth/huggingface/callback` receives the provider state and forwards it to this route, so one registered callback serves both flows.
4. Access and refresh tokens are encrypted; the provider view exposes `authMethod`, `accountLabel` and `credentialExpiresAt`, never the token.

To sign in with Hugging Face and connect the account in one step, use `/api/auth/huggingface/start`, callback and exchange as described in [authentication](authentication.md#hugging-face-ai-account-sign-in). That flow also creates the same provider record and issues the HacingHub session.

If `HACINGHUB_HF_CLIENT_ID` is unset, the capabilities endpoint reports the connection as disabled and the start routes return 503. Refresh failures become normalized `auth_failed` provider errors and require reconnecting the account.

## Local and compatible endpoints

`ollama` defaults to `http://127.0.0.1:11434/v1`. `compatible` requires an explicit base URL and is intended for vLLM, LM Studio, LiteLLM, LocalAI and custom inference servers. Both use the OpenAI-compatible adapter. Model discovery calls `GET /models`; it is a real request to the configured endpoint and is not claimed to succeed unless the endpoint is reachable.

The hosted OpenAI-compatible kinds (`groq`, `mistral`, `deepseek`, `openrouter`, `xai`, `together`, `fireworks`, `perplexity`, `qwen`, `moonshot`, `cerebras`, `cohere`) use the same adapter. A few hosts do not expose `GET /models`; in that case discovery returns an empty list and the health check reports that the endpoint is reachable but has no model list. Add those model IDs manually.

## Adapter contract

All adapters implement `ProviderAdapter` in `apps/api/src/providers/types.ts`:

```ts
interface ProviderAdapter {
  kind: string;
  chat(ctx, request, signal): Promise<AdapterResult>;
  chatStream(ctx, request, signal): AsyncGenerator<AdapterEvent>;
  listModels?(ctx): Promise<DiscoveredModel[]>;
  test(ctx): Promise<ProviderTestResult>;
}
```

`AdapterContext` contains the decrypted key, base URL, organization, custom headers, provider config and names. `AdapterResult` contains content, nullable usage, `usageEstimated`, and a finish reason.

The OpenAI-compatible adapter sends `stream_options.include_usage` only for the `openai` kind by default. Set provider config `{ "supportsStreamUsage": true }` for a compatible endpoint that reports usage during streaming; otherwise streamed usage is absent and marked as estimated.

Errors must become `ProviderError` with:

- `auth_failed` for 401/403;
- `rate_limited` for 429;
- `provider_error` otherwise;
- `retryable` for 408, 409, 429 and 5xx.

## Adding a provider

1. Add the adapter under `apps/api/src/providers/`.
2. Register it in `ADAPTERS` and add a default URL in `DEFAULT_BASE_URLS`.
3. Extend `providerKindSchema` in `packages/shared/src/index.ts`.
4. Add the display label and any credential fields in the providers page.
5. Add tests against a local mock upstream. Do not call a paid API in CI.
6. Document any quirks: token accounting, streaming frames, tool-call format, model discovery.

## External adapter host

An `external` provider points at a host implementing [adapter-protocol.md](adapter-protocol.md). The bundled PHP gateway supports two remote kinds:

- `ollama`: local or remote Ollama `/api/chat`, model discovery at `/api/tags`.
- `openai`: any OpenAI-compatible `/chat/completions` and `/models`.

Provider config for an external registration:

```json
{
  "remoteKind": "ollama",
  "remoteBaseUrl": "http://127.0.0.1:11434",
  "allowPrivate": true
}
```

`allowPrivate` defaults to true for Ollama and false for OpenAI-compatible hosts. Set it only when you intend to reach a private network.

## Credential lifecycle

Credentials are encrypted before insert. Updating with an empty string clears the credential. The list endpoint returns `hasCredential`, `authMethod`, `accountLabel`, `credentialExpiresAt` and a masked hint only. A provider health check reports latency and a normalized detail; it does not spend tokens. OAuth access tokens are refreshed inside the request path when they are within two minutes of expiry.

## Model discovery

`POST /providers/:id/discover-models` calls the adapter's `listModels` when present and marks models already registered. Discovery does not register models automatically; the user confirms which ones to add.

## Testing honestly

The mock provider exercises the full API path without external network access. Automated tests use it. Real providers require credentials and are not claimed as verified by this repository's test suite.
