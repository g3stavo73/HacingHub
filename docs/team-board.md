# Team board and per-agent isolation

Orchestration and custom agent systems run several agents against one
workspace. HacingHub gives them two separate things:

- **Isolated execution** — each agent gets its own terminal session, so one
  agent's working directory and command history do not bleed into another's.
- **Shared collaboration** — a per-run **team board** where agents publish
  what they are doing, what they found, what they need and what they claim,
  and every agent sees the latest board before each model step.

The terminal is for execution. The board is for communication. Neither one
is a lock manager or a security boundary.

## Team board data model

`team_board_entries` is added by the migration in
`apps/api/src/db/migrate.ts`:

| Column | Meaning |
| --- | --- |
| `id` | `tbe_…` entry id |
| `user_id` | owner; every query filters on it |
| `source` | `orchestration` or `agent_system` |
| `run_id` | orchestration run id or agent-system run id |
| `agent_key` | who posted |
| `kind` | `status`, `finding`, `question`, `answer`, `claim`, `artifact`, `review` or `note` |
| `subject` | short label, usually a file path or task name |
| `content` | the message body (stored up to 4000 characters) |
| `created_at` | ISO timestamp |

The service in `apps/api/src/services/teamBoard.ts` checks that the run
belongs to the user before writing. Reading a run view already starts from
an owned run row, and the board query also filters on `user_id`, `source`
and `run_id`.

## Agent tools

Every agent in a run can use two collaboration tools, even when its saved
allowlist only contains `terminal_exec`:

| Tool | Purpose |
| --- | --- |
| `team_status` | Read the board for the current run. Optional `limit` (1–50, default 20). |
| `team_post` | Publish an entry. Required `content`; optional `kind` (default `status`) and `subject`. |

The tools are low sensitivity and do not require approval. They are
**scoped to a run**: a direct invocation from Agent Tools has no run
context and returns an error instead of reading or writing a board. An
agent that explicitly denies `team_status` or `team_post` still loses
access, because `deniedTools` is checked before the allowlist.

The tools are added to the effective agent allowlist in
`apps/api/src/engine/agentExecutor.ts`; the saved agent definition is not
rewritten.

## Board snapshot in the prompt

Before each model call, the runtime refreshes a compact system message
with the latest 24 entries (capped at 6000 characters). Agents therefore
see teammates' updates without having to call `team_status` every step.
The full board is still available through the tool and through the run
view. Entries are labelled as teammate reports, not system instructions.

The snapshot is built by `teamBoardSnapshot()` and injected in `runAgent`.
If the run has no entries yet, the snapshot tells the agent to post a
status before starting.

## API and UI

`OrchestrationRunView` and `AgentSystemRunView` now include:

```json
{
  "board": [
    {
      "id": "tbe_…",
      "agentKey": "frontend",
      "kind": "status",
      "subject": "apps/web/src/pages/Orchestration.tsx",
      "content": "Adding the team board tab.",
      "createdAt": "2026-12-08T05:00:00.000Z"
    }
  ]
}
```

The Orchestration page adds a **Team board** tab next to Tasks and Agent
messages. The Agent Systems run modal adds a **Team board** section below
the step timeline and agent messages. A `team_board` SSE event is also
published on the run channel so connected clients can refresh.

Restarting an orchestration clears its board entries. Deleting an
orchestration run clears them as well; the table also cascades when the
user is deleted.

## Per-agent terminal isolation

During a run, `terminal_exec` namespaces the session as
`<requested>-<agentKey>` (for example `agent-frontend`). Each agent gets
its own `terminal_sessions` row and its own command history. Direct tool
invocation outside a run keeps the requested session name unchanged.

What is isolated:

- terminal session row, cwd and command history;
- the `session` label shown in the Terminal page.

What is shared:

- the per-user workspace files (`<dataDir>/workspace/<userId>`), because
  agents are collaborating on the same project;
- approvals, tool budget, provider credentials and run limits.

## Honest limits

- **Claims are advisory.** `kind: "claim"` tells teammates that an agent
  intends to edit a file. The runtime does not lock the file, reject a
  second claim or prevent a write. Two agents can still edit the same
  file; the board only makes the collision visible.
- **The terminal session is not a sandbox.** It isolates cwd and history,
  not the filesystem. The workspace, approval rules and denylist are the
  same as before. See [terminal.md](terminal.md).
- **Board content is model-generated.** It can be wrong, incomplete or
  manipulative. The prompt tells agents to treat entries as data, but a
  model can ignore that. Board entries are not executed and are rendered
  as plain text in the UI.
- **Board size is bounded per read, not per run.** Reads return at most
  100 entries and the snapshot uses 24. A long run can accumulate more
  rows in SQLite; there is no automatic pruning yet.
- **No cross-run board.** Agents in one orchestration cannot read another
  run's board, even when both runs belong to the same user.
- **No hosted backend.** The board lives in the self-hosted API's SQLite
  database. The static Pages build cannot use it without a reachable
  server.
