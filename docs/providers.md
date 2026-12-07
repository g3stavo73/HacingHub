# Providers

## Supported kinds

| Kind | Transport | Default base URL | Credential |
| --- | --- | --- | --- |
| `openai` | OpenAI-compatible `/chat/completions` and `/models` | `https://api.openai.com/v1` | Bearer API key |
| `anthropic` | Messages API with SSE | `https://api.anthropic.com` | `x-api-key` |
| `gemini` | `generateContent` / `streamGenerateContent` | `https://generativelanguage.googleapis.com` | API key query parameter |
| `mock` | Deterministic local generator | `mock://local` | none |
| `external` | Adapter protocol v1 over HTTP | configured adapter host | optional gateway token |

Register a provider in **Providers**, add models with their context window, output limit, prices and capabilities, then enable it. Models are the unit selected by chat, comparison and agents.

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

Credentials are encrypted before insert. Updating with an empty string clears the credential. The list endpoint returns `hasCredential` and a masked hint only. A provider health check reports latency and a normalized detail; it does not spend tokens.

## Model discovery

`POST /providers/:id/discover-models` calls the adapter's `listModels` when present and marks models already registered. Discovery does not register models automatically; the user confirms which ones to add.

## Testing honestly

The mock provider exercises the full API path without external network access. Automated tests use it. Real providers require credentials and are not claimed as verified by this repository's test suite.
