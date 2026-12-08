# AI integrations

Providers answer model requests. Integrations connect everything else: HTTP APIs, MCP servers, external agents, model gateways and installed CLI tools.

There is no standalone Integrations page: its content lives in **Agent Tools → Integrations** (`/tools?section=integrations`), alongside the Skills catalog and the MCP section. The API below is unchanged.

An integration is owned by one user. Credentials are encrypted with the instance key and never returned by the API. Agents can only call an integration operation that the user has configured, and `integration_call` is a high-sensitivity tool that requires approval by default.

## The platform GitHub App card

The **Agent Tools → Integrations** section also carries a platform-managed **GitHub App** card at the top, separate from the user-created integrations below it. It is not a user integration: it authenticates the platform itself to GitHub repositories where the App is installed, so agents can read repositories, issues and pull requests (and, when writes are enabled, create issues and comments) through it.

The card shows the App status (`configured` / `not configured`), slug and App ID (`6101774`), whether writes are enabled, the installations the server can see, the App's permissions (Contents, Issues and Pull requests read/write; Metadata read-only), an **Install the App** link (<https://github.com/apps/hacinghub>), and a **Test connection** button with a `test passed` / `test failed` / `never tested` badge. Like any integration here, the App is only operational after a successful connection test.

The App reports "not configured" until a private key is set on the server — no private key exists yet — and the card shows `no server connected` on the static Pages site, where the status cannot be checked and the test cannot run. See [github-app.md](github-app.md) for installation, the private key, the `POST /github/test` route and the agent tools.

## Kinds

| Kind | Transport | Typical use |
| --- | --- | --- |
| `http` | JSON over HTTP | REST APIs, Hugging Face Inference, Ollama, internal services |
| `mcp` | MCP Streamable HTTP JSON-RPC | Tool servers that expose MCP tools |
| `cli` | Restricted workspace subprocess | Installed CLIs such as `hf`, `ollama`, `gh`, `openhands` or `aider` |
| `agent` | JSON over HTTP | An external agent service with a request/response contract |
| `gateway` | JSON over HTTP | LiteLLM, vLLM gateways or routing layers |

`http`, `agent`, `gateway` and `mcp` require a base URL. `cli` uses `config.command` and does not need a URL.

## Authentication

| `authType` | Behaviour |
| --- | --- |
| `none` | No credential header |
| `bearer` | `Authorization: Bearer <secret>` |
| `api_key` | Secret in `authHeader`, default `x-api-key` |
| `basic` | `Authorization: Basic base64(username:password)` |

The secret is stored as encrypted JSON. Updating with an empty secret clears it. The list response includes `hasCredential` and a short masked hint only.

## Operations

Each operation is a named action. The shape depends on the integration kind.

HTTP, agent and gateway:

```json
[
  { "name": "chat", "method": "POST", "path": "/chat/completions" },
  { "name": "health", "method": "GET", "path": "/health" }
]
```

MCP:

```json
[
  { "name": "tools/list", "tool": "tools/list" },
  { "name": "search", "tool": "search_web" }
]
```

CLI:

```json
[
  { "name": "version", "command": "hf --version" },
  { "name": "whoami", "command": "hf auth whoami" },
  { "name": "download", "command": "hf download {{repo_id}}" }
]
```

`{{name}}` placeholders are shell-quoted before substitution. If a template has no placeholder, the arguments object is not appended automatically.

## Execution flow

1. `POST /api/integrations/:id/test` performs a non-spending reachability check.
2. `POST /api/integrations/:id/execute` runs one configured operation.
3. The result is stored in `integration_runs` with status, exit code or HTTP status, output, error and duration.
4. `GET /api/integration-runs` returns recent runs for the user.

HTTP operations only use a path on the configured origin. Absolute URLs that change the origin are rejected. CLI operations run through the same restricted terminal service described in [terminal.md](terminal.md). MCP operations perform `initialize`, then `tools/list` or `tools/call`.

## Example: Hugging Face Inference

```bash
curl -X POST http://localhost:12000/api/integrations \
  -H "authorization: Bearer $HACINGHUB_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "name": "Hugging Face Inference",
    "kind": "http",
    "category": "AI platform",
    "baseUrl": "https://router.huggingface.co/v1",
    "authType": "bearer",
    "apiKey": "hf_...",
    "operations": [
      { "name": "chat", "method": "POST", "path": "/chat/completions" }
    ]
  }'
```

This is a direct HTTP integration. It is separate from a Hugging Face provider connection, which uses the model gateway and supports account OAuth.

## Example: MCP server

```json
{
  "name": "Local MCP",
  "kind": "mcp",
  "baseUrl": "http://127.0.0.1:8000/mcp",
  "authType": "none",
  "operations": [{ "name": "tools/list", "tool": "tools/list" }]
}
```

The client sends protocol version `2025-03-26` in the initialize params, sends it in the `MCP-Protocol-Version` header on later requests, and carries `mcp-session-id` when the server returns one. Both JSON and `text/event-stream` responses are accepted.

## CLI discovery

`GET /api/integrations/cli/discover` probes a fixed list of known commands with `--version` and a short timeout. It reports availability and version. It does not execute arbitrary user-provided commands during discovery.

## Limits

- Integration execution is synchronous and runs inside the API process.
- CLI execution is a restricted subprocess, not a container or VM.
- MCP tool calls run without an LLM loop; the caller supplies the operation and arguments.
- No retry queue or scheduled integration jobs yet.
