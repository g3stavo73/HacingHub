import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronRight,
  Clock3,
  Code2,
  FolderOpen,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Shield,
  TerminalSquare,
  Trash2,
} from 'lucide-react';
import type { TerminalCommandView, TerminalSessionView } from '@hacinghub/shared';
import { api } from '../api';
import { useAuth, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, Field, Modal, PageHead } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';
import { formatMs, timeAgo } from '../lib/format';

const QUICK_COMMANDS = [
  { label: 'pwd', command: 'pwd' },
  { label: 'ls', command: 'ls -la' },
  { label: 'Node', command: 'node --version' },
  { label: 'Python', command: 'python3 --version' },
  { label: 'Git', command: 'git status --short --branch' },
];

export function Terminal() {
  const { push } = useToast();
  const { serverConnected } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rootParam = searchParams.get('root') ?? '';
  const [sessions, setSessions] = useState<TerminalSessionView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [commands, setCommands] = useState<TerminalCommandView[]>([]);
  const [command, setCommand] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [sessionName, setSessionName] = useState('');
  const [sessionCwd, setSessionCwd] = useState('');
  const [creating, setCreating] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  const selected = sessions.find((session) => session.id === selectedId) ?? sessions[0] ?? null;
  const history = useMemo(() => [...commands].reverse(), [commands]);
  const visibleHistory = useMemo(
    () => (errorsOnly ? history.filter((entry) => entry.status !== 'ok' || entry.stderr) : history),
    [history, errorsOnly],
  );
  const failedCount = useMemo(
    () => history.filter((entry) => entry.status !== 'ok').length,
    [history],
  );

  const loadSessions = useCallback(async () => {
    if (!serverConnected) {
      setLoading(false);
      return [];
    }
    setLoading(true);
    try {
      const list = await api<TerminalSessionView[]>('/terminal/sessions');
      setSessions(list);
      setSelectedId((current) => current ?? list[0]?.id ?? null);
      setError(null);
      return list;
    } catch (caught) {
      setError(caught);
      return [];
    } finally {
      setLoading(false);
    }
  }, [serverConnected]);

  const loadCommands = useCallback(async (sessionId: string) => {
    if (!serverConnected) return;
    try {
      setCommands(await api<TerminalCommandView[]>(`/terminal/sessions/${sessionId}/commands?limit=100`));
    } catch (caught) {
      setError(caught);
    }
  }, [serverConnected]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (rootParam) setSessionCwd(rootParam);
  }, [rootParam]);

  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setCreateOpen(true);
    if (rootParam) setSessionCwd(rootParam);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, rootParam]);

  useEffect(() => {
    if (selectedId) void loadCommands(selectedId);
  }, [selectedId, loadCommands]);

  useEffect(() => {
    const node = outputRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [commands.length, running]);

  const createSession = async () => {
    setCreating(true);
    try {
      const created = await api<TerminalSessionView>('/terminal/sessions', {
        method: 'POST',
        body: { name: sessionName.trim(), cwd: sessionCwd.trim() },
      });
      setCreateOpen(false);
      setSessionName('');
      setSessionCwd('');
      await loadSessions();
      setSelectedId(created.id);
      push('success', 'Terminal session created', created.name);
    } catch (caught) {
      setError(caught);
    } finally {
      setCreating(false);
    }
  };

  const removeSession = async (session: TerminalSessionView) => {
    if (!window.confirm(`Delete terminal session “${session.name}” and its command history?`)) return;
    try {
      await api(`/terminal/sessions/${session.id}`, { method: 'DELETE' });
      if (selectedId === session.id) setSelectedId(null);
      await loadSessions();
      push('success', 'Session deleted');
    } catch (caught) {
      setError(caught);
    }
  };

  const run = async (value = command) => {
    const trimmed = value.trim();
    if (!selected || !trimmed || running) return;
    setRunning(true);
    setCommand('');
    try {
      const result = await api<TerminalCommandView>(`/terminal/sessions/${selected.id}/exec`, {
        method: 'POST',
        body: { command: trimmed },
      });
      setCommands((current) => [result, ...current]);
      await loadSessions();
      if (result.status !== 'ok') push('error', `Command ${result.status}`, result.stderr || `Exit ${result.exitCode ?? '—'}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setRunning(false);
      inputRef.current?.focus();
    }
  };

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Infrastructure · Agent tools · Terminal"
          title="Terminal"
          description="A real shell runs on a HacingHub server."
        />
        <ServerRequired
          page="Terminal"
          description="The terminal runs real commands in the server workspace, so it needs a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Infrastructure · Agent terminal"
        title="A real command environment"
        description="Run commands in a private per-user workspace with output capture, timeouts and resource limits. The same execution surface is available to agents as the terminal_exec tool — under the same approval and isolation rules."
        actions={
          <>
            <button className="btn" onClick={() => void loadSessions()}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
              <Plus size={14} /> New session
            </button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void loadSessions()} />
        </div>
      )}

      <div className="terminal-layout">
        <aside className="card terminal-sessions">
          <div className="card-head">
            <h3>Sessions</h3>
            <Badge>{sessions.length}</Badge>
          </div>
          <div className="session-list">
            {loading ? (
              <div className="col" style={{ gap: 8, padding: 12 }}>
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="skeleton" style={{ height: 46 }} />
                ))}
              </div>
            ) : sessions.length ? (
              sessions.map((session) => (
                <button
                  key={session.id}
                  className={`session-item ${selected?.id === session.id ? 'active' : ''}`}
                  onClick={() => setSelectedId(session.id)}
                >
                  <div className="session-icon"><TerminalSquare size={14} /></div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small strong truncate">{session.name}</div>
                    <div className="tiny dim truncate">
                      <FolderOpen size={10} /> {session.cwd || '/'} · {session.commandCount} commands
                    </div>
                    <div className="tiny dim truncate">
                      {session.status}
                      {session.lastExitCode !== null && ` · last exit ${session.lastExitCode}`}
                      {` · ${timeAgo(session.updatedAt)}`}
                    </div>
                  </div>
                  <ChevronRight size={13} className="dim" />
                </button>
              ))
            ) : (
              <EmptyState
                icon={<TerminalSquare />}
                title="No sessions"
                description="Create a workspace session to start running commands."
                action={<button className="btn btn-sm" onClick={() => setCreateOpen(true)}>Create session</button>}
              />
            )}
          </div>
          <div className="terminal-isolation">
            <Shield size={13} />
            <span>Workspace subprocess · no host credentials in env</span>
          </div>
        </aside>

        <section className="terminal-main">
          <div className="terminal-head">
            <div className="row" style={{ gap: 8, minWidth: 0 }}>
              <span className="terminal-dot red" />
              <span className="terminal-dot amber" />
              <span className="terminal-dot green" />
              <span className="terminal-title truncate">
                {selected ? `${selected.name} — ${selected.cwd || '/'}` : 'no session'}
              </span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              {selected && (
                <>
                  <Badge tone={selected.status === 'active' ? 'ok' : 'neutral'} dot>
                    {selected.status}
                  </Badge>
                  {selected.lastExitCode !== null && (
                    <Badge tone={selected.lastExitCode === 0 ? 'ok' : 'danger'}>
                      exit {selected.lastExitCode}
                    </Badge>
                  )}
                  <button className="icon-btn" title="Delete session" onClick={() => void removeSession(selected)}>
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="terminal-output" ref={outputRef}>
            {!selected ? (
              <div className="terminal-placeholder">
                <TerminalSquare size={30} />
                <p>Create a terminal session to start.</p>
              </div>
            ) : (
              <>
                <div className="terminal-banner">
                  <div className="row" style={{ gap: 7 }}>
                    <Code2 size={13} />
                    <span>HacingHub agent terminal · {selected.name}</span>
                  </div>
                  <span className="tiny dim">{selected.status} · {selected.commandCount} commands · created {timeAgo(selected.createdAt)}</span>
                </div>
                <div className="row-between" style={{ padding: '6px 2px 2px' }}>
                  <span className="tiny dim">
                    {history.length} command{history.length === 1 ? '' : 's'}
                    {failedCount > 0 && ` · ${failedCount} failed`}
                  </span>
                  <label className="row tiny muted" style={{ gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={errorsOnly}
                      onChange={(event) => setErrorsOnly(event.target.checked)}
                    />
                    Errors only
                  </label>
                </div>
                {visibleHistory.length ? (
                  visibleHistory.map((entry) => (
                    <div className="terminal-block" key={entry.id}>
                      <div className="terminal-prompt">
                        <span className="prompt-sign">❯</span>
                        <span className="mono">{entry.command}</span>
                        <span className="grow" />
                        <span className={`terminal-exit ${entry.status === 'ok' ? 'ok' : 'bad'}`}>
                          {entry.status === 'ok' ? '0' : entry.exitCode ?? entry.status}
                        </span>
                        <span className="tiny dim">{formatMs(entry.durationMs)}</span>
                      </div>
                      {entry.stdout && <pre className="terminal-stdout">{entry.stdout}</pre>}
                      {entry.stderr && <pre className="terminal-stderr">{entry.stderr}</pre>}
                    </div>
                  ))
                ) : (
                  <div className="terminal-placeholder">
                    <TerminalSquare size={24} />
                    <p>
                      {history.length
                        ? 'No failed commands in this session.'
                        : 'No commands yet — run one below or pick a quick command.'}
                    </p>
                  </div>
                )}
                {running && (
                  <div className="terminal-running">
                    <Loader2 size={13} className="spin" />
                    <span>Running…</span>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="terminal-composer">
            <div className="quick-row">
              {QUICK_COMMANDS.map((quick) => (
                <button key={quick.label} className="quick-chip" onClick={() => void run(quick.command)} disabled={!selected || running}>
                  {quick.label}
                </button>
              ))}
            </div>
            <form
              className="terminal-input-row"
              onSubmit={(event) => {
                event.preventDefault();
                void run();
              }}
            >
              <span className="prompt-sign">❯</span>
              <input
                ref={inputRef}
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder={selected ? 'Enter a command…' : 'Create a session first'}
                disabled={!selected || running}
                spellCheck={false}
                autoComplete="off"
              />
              <button className="btn btn-primary btn-sm" type="submit" disabled={!selected || running || !command.trim()}>
                {running ? <Loader2 size={13} className="spin" /> : <Play size={13} />} Run
              </button>
            </form>
            <div className="terminal-note">
              <AlertTriangle size={12} />
              <span>
                Commands run as a restricted subprocess inside the workspace under the API process
                user. This is not a virtual machine or a hardened container; privileged operations and
                common host secret paths are blocked. Use a container or dedicated host for untrusted users.
                Stored credentials are never printed into terminal output.
              </span>
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-3 terminal-foot-cards mt-16">
        <div className="card card-pad">
          <div className="row" style={{ gap: 8 }}>
            <Clock3 size={15} className="accent-text" />
            <span className="strong small">Execution limits</span>
          </div>
          <p className="tiny muted mt-8">
            Server-enforced timeouts, CPU/memory/file limits via prlimit, and output caps. Processes are
            killed as a group when they exceed the budget.
          </p>
        </div>
        <div className="card card-pad">
          <div className="row" style={{ gap: 8 }}>
            <Shield size={15} className="accent-text" />
            <span className="strong small">Tool policy</span>
          </div>
          <p className="tiny muted mt-8">
            Agents reach this environment through terminal_exec. The tool is high sensitivity and requires
            approval unless the agent is explicitly pre-approved by the user.
          </p>
        </div>
        <div className="card card-pad">
          <div className="row" style={{ gap: 8 }}>
            <Code2 size={15} className="accent-text" />
            <span className="strong small">Same workspace</span>
          </div>
          <p className="tiny muted mt-8">
            Files created by the terminal are visible to file tools and vice versa. Each user gets an
            isolated data directory, and sessions keep their own working directory.
          </p>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New terminal session"
        footer={
          <>
            <button className="btn" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={() => void createSession()} disabled={!sessionName.trim() || creating}>
              {creating ? <span className="spinner" /> : <Plus size={13} />} Create session
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Session name" hint="letters, numbers, spaces, dot, dash" full>
            <input className="input" value={sessionName} onChange={(event) => setSessionName(event.target.value)} placeholder="research" />
          </Field>
          <Field label="Working directory" hint="relative to your workspace" full>
            <input className="input mono" value={sessionCwd} onChange={(event) => setSessionCwd(event.target.value)} placeholder="projects/analysis" />
          </Field>
        </div>
      </Modal>
    </>
  );
}
