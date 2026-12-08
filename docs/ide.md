# IDE

The IDE (`/ide`) is an in-app code editor for the agent workspace — the same
private per-user workspace the file tools use
(`<dataDir>/workspace/<userId>`). It lets the user view, edit and create text
files without leaving HacingHub. The nav agent owns the `/ide` route; this
page documents the editor and its API.

## What it does

- **File tree** — `GET /api/ide/tree` returns the workspace as a nested tree
  (directories first within each level, alphabetical), up to 6 levels deep
  and 2000 entries. Hidden files and folders (names starting with `.`) are
  not shown. Each entry reports its size and whether it is editable.
- **Project scope** — every endpoint accepts an optional `root` query or
  body field. `/ide?root=projects/<slug>` opens the IDE on a conversation's
  project folder; all tree and file calls carry the same scope. Empty
  `root` means the workspace root.
- **Read** — `GET /api/ide/file?path=<relative path>&root=<scope>` returns
  the file content. Only text files (same extension list as the file tools)
  up to 1 MB can be opened.
- **Write** — `PUT /api/ide/file` with `{ path, content, root }` writes a
  text file up to 1 MB, creating parent directories as needed. Overwriting
  an existing file is allowed; the editor warns about unsaved changes
  before switching files. Ctrl/Cmd+S saves.

## Workspace scoping and traversal protection

Every path is resolved against the requesting user's own workspace root and
checked with the same boundary the file tools use: a lexical check that the
resolved path stays inside the root, plus `assertWorkspacePath`, which
resolves symlinks and rejects reads and writes through a symlink that
escapes the workspace. Absolute paths are rejected. Another user's files
are unreachable: the path simply does not exist inside the caller's
workspace (404).

## Approval rules

Edits made in the IDE are the **signed-in user's own action** and need no
approval — the same boundary as the Terminal page's exec route. Agents
must never reach these endpoints: their only write route is the
`file_write` tool, which is high-sensitivity and approval-gated (see
`apps/api/src/tools/builtin.ts` and `apps/api/src/tools/runtime.ts`). There
is no second approval system for the IDE, by design — the IDE write
endpoint is user-only, and agent writes go through the existing approval
path. This is pinned by a test in `apps/api/test/ide.test.ts`.

## Honest limits

- Plain text editor: no syntax highlighting, no IntelliSense, no
  multi-cursor editing, no search-and-replace across files.
- No terminal or PTY inside the editor — use the Terminal page for
  commands. Agent terminal access is approval-gated through
  `terminal_exec`.
- No hosted sync, no collaboration, no git integration.
- Text files only, 1 MB maximum per file; binary files are shown in the
  tree as non-editable.
- The IDE does not execute code. Running code is the Python worker
  (`python_exec`) or the terminal, both approval-gated for agents.
