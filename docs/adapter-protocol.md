# External adapter protocol v1

An external adapter host is an HTTP service that speaks this contract. The bundled PHP gateway implements it for Ollama and OpenAI-compatible providers.

## Envelope

Every endpoint accepts `POST` JSON:

```json
{
  "provider": {
    "kind": "ollama",
    "baseUrl": "http://127.0.0.1:11434",
    "apiKey": "",
    "headers": {},
    "config": {}
  },
  "request": {
    "model": "llama3.2",
    "messages": [{ "role": "user", "content": "Hello" }],
    "temperature": 0.7,
    "maxTokens": 512
  }
}
```

`provider.kind` is adapter-specific. `request` follows the shared chat request shape.

## Endpoints

### `POST /v1/chat`

Returns:

```json
{
  "content": "Hello",
  "usage": { "inputTokens": 5, "outputTokens": 3, "totalTokens": 8 },
  "usageEstimated": false,
  "finishReason": "stop"
}
```

`usage` may be null when the upstream does not report it. In that case set `usageEstimated: true`.

### `POST /v1/chat/stream`

Returns `text/event-stream`. Each `data:` frame is one JSON object:

```json
{ "type": "text", "text": "Hel" }
{ "type": "usage", "usage": { "inputTokens": 5, "outputTokens": 3, "totalTokens": 8 } }
{ "type": "finish", "reason": "stop" }
{ "type": "error", "message": "upstream failed" }
```

The API assembles text and usage, then emits its own SSE to the browser. The adapter host should send `: connected` first if it follows the PHP implementation.

### `POST /v1/models`

Returns:

```json
{ "models": [{ "modelId": "llama3.2:latest", "displayName": "llama3.2:latest" }] }
```

### `POST /v1/test`

Returns:

```json
{ "ok": true, "latencyMs": 12, "detail": "reachable" }
```

## Errors

Return a JSON envelope with an HTTP status:

```json
{ "error": { "code": "blocked_host", "message": "Provider host resolves to a private address" } }
```

The API maps 401/403 to `auth_failed`, 429 to `rate_limited`, and other statuses to `provider_error`.

## Gateway authentication

If `GATEWAY_TOKEN` is set, send `x-gateway-token` on every request. The `/health` endpoint is exempt.

## SSRF rules

The bundled gateway resolves the provider host before each request. Private and reserved addresses are blocked unless `provider.config.allowPrivate` is true. Ollama defaults to allowing private addresses; OpenAI-compatible defaults to denying them. Only `http` and `https` schemes are accepted.
