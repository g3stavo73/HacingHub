# Agent behavior settings

Two agent behaviors are persisted as real settings (Settings → Agent
behavior) and injected into every orchestration / agent-system run's system
prompt. They are **prompt-level instructions**: they change what the model
is told, not what the runtime enforces.

## Team instructions

`teamInstructions` (string, stored per user in the settings row).

- Empty means "use the built-in rules". The built-in rules live in one
  place, `DEFAULT_TEAM_INSTRUCTIONS` in `packages/shared/src/index.ts`, and
  are shown in the settings editor so the user edits from the real text
  instead of a blank box. Saving an empty field restores the built-in rules.
- The built-in rules cover: respect role boundaries (do only your assigned
  work), take turns and build on teammates' output instead of starting
  over, do not correct a teammate unless their mistake blocks your task
  (flag it and explain why instead of silently fixing it), do not redo or
  overwrite a teammate's output without cause (say what changed and why),
  respect subtask ownership (ask or delegate back instead of silently
  overwriting), and if you disagree, say so with reasons and let the
  coordinator (or the user) decide.
- The effective rules are injected into `agentSystemPrompt` for every run
  (orchestration and custom agent systems alike), under a "Teamwork rules"
  section, via `effectiveTeamInstructions()` in
  `apps/api/src/services/settings.ts`.

## Terminal thinking loop

`terminalThinking` (object: `{ enabled: boolean, requireInvestigation: boolean }`,
both default `true`).

- When `enabled`, agents that have the `terminal_exec` tool get a
  "Terminal thinking loop" section in their system prompt: **think → act
  via the terminal → reflect**. Before running a command the agent must
  state what it is trying to find out or change and why; it runs the
  smallest command that answers the question; then it reads the output,
  interprets it, and only then decides the next step. It must never emit
  code without thinking first.
- When `requireInvestigation` is on, the section also forbids writing,
  modifying, or proposing code until evidence has been gathered — read the
  relevant files, check the current state, run diagnostics first. When it
  is off, that rule softens to "prefer to investigate first".
- When `enabled` is off, the prompt carries no trace of the loop.
- Agents without `terminal_exec` never get the section, even when enabled:
  the loop only matters for agents that can run terminal commands.
- The section is built by `terminalThinkingSection()` in
  `apps/api/src/engine/agentExecutor.ts`.

## Team board

Orchestration and agent-system runs also share a per-run **team board**
(`team_board_entries`). Agents publish status, findings, questions,
claims and artifacts with `team_post`, read it with `team_status`, and
receive a compact snapshot before every model step. The board is separate
from the terminal: the terminal is execution, the board is communication.
See [team-board.md](team-board.md).

The board tools are added to every run agent's effective allowlist unless
the agent explicitly denies them. Claims are advisory; the runtime does
not lock files. Each agent's `terminal_exec` session is namespaced by its
agent key, so cwd and command history are isolated while workspace files
remain shared.

## Where the pieces live

| Piece | Location |
| --- | --- |
| Schemas, `SettingsView`, `DEFAULT_TEAM_INSTRUCTIONS` | `packages/shared/src/index.ts` |
| Defaults, persistence, `effectiveTeamInstructions()` | `apps/api/src/services/settings.ts` |
| Prompt injection (`teamInstructionsSection()`, `terminalThinkingSection()`) | `apps/api/src/engine/agentExecutor.ts` |
| UI (textarea + reset, two toggles) | `apps/web/src/pages/Settings.tsx` |
| Tests | `apps/api/test/agent-behavior.test.ts` |

Old settings rows (written before these fields existed) still load: the
new fields fall back to their defaults (`teamInstructions: ''`,
`terminalThinking: { enabled: true, requireInvestigation: true }`), and
`settingsPatchSchema` accepts patches that omit them.

## Honest limits

- **Prompt instructions steer the model; they cannot force it to reason.**
  A model can ignore the loop, skip the investigation, or rewrite a
  teammate's work anyway. The setting changes what the model is told, and
  the run transcript is the only way to check whether it complied.
- **No runtime enforcement.** `apps/api/src/tools/runtime.ts` was left
  untouched on purpose: the runtime cannot tell whether the model "thought"
  before a call without parsing its prose, and that check would be both
  brittle and a new failure mode. The hard guardrails that do exist are
  unchanged: `terminal_exec` is high-sensitivity and approval-gated, and
  tool budgets still cap how many calls a run can make.
- **Per-user, not per-agent or per-run.** The same team rules and thinking
  loop apply to every agent of that user. An individual agent's own
  `instructions` field still takes precedence in the prompt order (it is
  listed first), so a per-agent instruction can refine or override the
  team behavior for that agent.
- **The loop only reaches agents through `agentSystemPrompt`.** Plain chat
  and comparison runs do not use that prompt and are unaffected.
