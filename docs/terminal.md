# Agent terminal

HacingHub includes a real command execution surface. It is used by the **Terminal** page (under the **More** menu), by the `terminal_exec` tool and by CLI integrations.

Agents can also be steered to investigate through the terminal before writing code: the **terminal thinking loop** setting (Settings → Agent behavior) adds a think → terminal → think section to the agent system prompt. It is a prompt instruction, not enforcement — see [agent-behavior.md](agent-behavior.md).

The terminal is a restricted subprocess inside a per-user workspace. It is not a virtual machine and not a hardened container. The platform blocks privileged operations and removes credentials from the child environment, but the operating system remains the final boundary.

## Workspace

Each user gets `<HACINGHUB_DATA_DIR>/workspace/<userId>` with mode `0700`. A session stores a relative working directory inside that root. Attempts to resolve the session directory outside the root are rejected.

A conversation can own a project folder (`projects/<slug>`, see the chat inspector). `/terminal?new=1&root=projects/<slug>` opens the create-session dialog with that relative cwd filled in, so the terminal, the IDE and the chat workspace panel operate on the same files. A session without `root` uses the workspace root, as before.

The chat inspector also embeds a compact terminal (`ChatTerminal`). It finds or creates the session whose `cwd` matches the conversation's project folder, runs commands through the same `/terminal/sessions/:id/exec` endpoint and shows the last 20 results. It is the same shell and the same approval/limit rules, not a second terminal implementation.

Commands themselves are not filesystem-confined. They run as the same operating-system user as the API, so an absolute path can still reach files that user can read. The denylist and minimal environment reduce accidents; they do not create a security boundary.

The terminal shares this workspace with `file_read`, `file_write` and `file_search`, so files created by an agent are visible in the terminal and vice versa. The IDE (`/ide`) edits the same workspace in the browser — see [ide.md](ide.md).

## Limits

| Control | Behaviour |
| --- | --- |
| Wall clock | Per-command timeout, capped by `HACINGHUB_TERMINAL_TIMEOUT_MS` |
| CPU | `prlimit --cpu` on Linux |
| Address space | `prlimit --as=536870912` (512 MB) on Linux |
| File descriptors | `prlimit --nofile=256` |
| Process group | `detached` child; the whole group is killed on timeout |
| Output | Captured stdout/stderr capped by `HACINGHUB_TERMINAL_MAX_OUTPUT_BYTES` |
| Environment | Minimal `PATH`, workspace `HOME`, workspace `TMPDIR`, no provider or platform secrets |
| Git | `GIT_TERMINAL_PROMPT=0` so commands fail instead of waiting for credentials |

`prlimit` limits are applied only when `/usr/bin/prlimit` exists. On Windows the service uses `cmd.exe` and skips POSIX resource limits. The platform is verified on Linux only.

## Blocked operations

The command policy rejects patterns including:

- `sudo`, user switching;
- mount, unmount, `chroot`, `nsenter`, `unshare`;
- container daemons and runtimes (`docker`, `podman`, `nerdctl`);
- host power operations, `mkfs`, raw `dd`;
- `/etc/shadow`, `/etc/passwd`, `/etc/sudoers`;
- `/root`, `/proc/1`, host `~/.ssh`;
- recursive deletion of `/`.

This is a denylist for safety and usability. It does not make the terminal a security boundary against a determined local attacker. Do not expose the platform to hostile users without an external sandbox, container runtime or dedicated machine.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/terminal/sessions` | List sessions with command counts |
| `POST` | `/api/terminal/sessions` | Create a session with a name and relative cwd |
| `DELETE` | `/api/terminal/sessions/:id` | Delete a session and its commands |
| `GET` | `/api/terminal/sessions/:id/commands` | Command history |
| `POST` | `/api/terminal/sessions/:id/exec` | Run a command |
| `GET` | `/api/terminal/commands` | Recent commands across sessions |

Execution request:

```json
{
  "command": "pwd && ls -la",
  "timeoutMs": 5000
}
```

Execution result:

```json
{
  "id": "tcmd_...",
  "sessionId": "ts_...",
  "command": "pwd && ls -la",
  "cwd": "projects/demo",
  "status": "ok",
  "exitCode": 0,
  "stdout": "...",
  "stderr": "",
  "durationMs": 18,
  "createdAt": "2026-12-07T00:00:00.000Z"
}
```

Statuses are `ok`, `failed`, `timeout` and `denied`.

## Tool integration

Agents in orchestration and custom agent systems use `terminal_exec`:

```json
{
  "command": "python3 analysis.py",
  "session": "agent",
  "timeoutMs": 20000
}
```

During a run the runtime namespaces the session as
`<requested>-<agentKey>` (for example `agent-frontend`), so each agent has
its own cwd and command history. The workspace files remain shared. See
[team-board.md](team-board.md).

The tool is in the default agent allowlist, high sensitivity, and requires approval by default — never pre-approved. The agent system prompt lists the agent's allowed tools with their descriptions and arguments, so a model knows the terminal exists and how to call it. An agent cannot grant itself the tool, widen its allowlist, or bypass approval. The tool declares its own handler timeout (120s), so `timeoutMs` up to the server cap is honored instead of being cut off by the generic tool timeout.

Two separate doors, never to be confused:

- The **Terminal page** HTTP routes run commands typed by the signed-in user themselves, in their own per-user workspace, and are intentionally ungated beyond authentication, rate limiting, and the denylist.
- **Agents have no path to those routes.** The only way an agent runs a shell command is the `terminal_exec` tool, which always goes through `executeTool` — allowlist, disabled-tools, and budget checks, the TypeScript baseline plus the .NET policy engine when it is up, and mandatory user approval.

The denylist is a tripwire against accidents, not a sandbox boundary: a determined command can still damage the workspace, so approval and the per-user workspace remain the real controls. CLI integrations use a session named `integration-<integrationId>` so their command history is separate.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HACINGHUB_TERMINAL_ENABLED` | `true` | Set `0` to disable execution |
| `HACINGHUB_TERMINAL_SHELL` | `/bin/sh` (Linux/macOS), `cmd.exe` (Windows) | Shell binary |
| `HACINGHUB_TERMINAL_TIMEOUT_MS` | `20000` | Per-command cap, maximum 120000 |
| `HACINGHUB_TERMINAL_MAX_OUTPUT_BYTES` | `200000` | Output cap, maximum 1000000 |

## Operational guidance

- Run the API as a dedicated, unprivileged account and keep the data directory readable only by that account.
- Keep the data directory outside shared or web-served paths.
- Do not put provider keys or instance secrets in the process environment of the API if agents can read their own environment; the terminal builds a minimal environment, but the parent process still has them.
- For multi-tenant or hostile use, replace the local subprocess with a container or microVM executor and keep the same session, command and approval contracts.
- Back up the data directory if terminal workspaces contain important artifacts.
