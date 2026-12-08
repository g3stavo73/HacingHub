import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Play, TerminalSquare } from 'lucide-react';
import type { TerminalCommandView, TerminalSessionView } from '@hacinghub/shared';
import { api } from '../api';

interface ChatTerminalProps {
  /** Conversation project slug; empty means the workspace root. */
  project: string | null;
}

/**
 * Compact terminal for the chat inspector. It reuses the conversation's
 * project folder as the session cwd, so commands see the same files as the
 * workspace panel and the IDE.
 */
export function ChatTerminal({ project }: ChatTerminalProps) {
  const root = project ? `projects/${project}` : '';
  const sessionName = `chat-${(project || 'workspace').slice(0, 40)}`;
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [commands, setCommands] = useState<TerminalCommandView[]>([]);
  const [command, setCommand] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setSessionId(null);
    setCommands([]);
    try {
      const sessions = await api<TerminalSessionView[]>('/terminal/sessions');
      const match = sessions.find((session) => session.cwd === root) ?? null;
      setSessionId(match?.id ?? null);
      setCommands(
        match
          ? await api<TerminalCommandView[]>(`/terminal/sessions/${match.id}/commands?limit=20`)
          : [],
      );
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [root]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const node = outputRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [commands.length, running]);

  const run = async () => {
    const trimmed = command.trim();
    if (!trimmed || running) return;
    setRunning(true);
    setError(null);
    try {
      let id = sessionId;
      if (!id) {
        const created = await api<TerminalSessionView>('/terminal/sessions', {
          method: 'POST',
          body: { name: sessionName, cwd: root },
        });
        id = created.id;
        setSessionId(id);
      }
      const result = await api<TerminalCommandView>(`/terminal/sessions/${id}/exec`, {
        method: 'POST',
        body: { command: trimmed },
      });
      setCommands((current) => [...current, result]);
      setCommand('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="chat-terminal">
      <div className="chat-terminal-output" ref={outputRef}>
        {commands.length ? (
          commands.map((entry) => (
            <div key={entry.id} className="chat-terminal-entry">
              <code className="chat-terminal-cmd">$ {entry.command}</code>
              <pre className={entry.status === 'ok' ? '' : 'failed'}>
                {entry.stdout || entry.stderr || `(exit ${entry.exitCode ?? '—'})`}
              </pre>
            </div>
          ))
        ) : (
          <p className="tiny dim">
            <TerminalSquare size={12} /> No commands yet in <code>{root || 'workspace root'}</code>.
          </p>
        )}
        {running && (
          <p className="tiny dim">
            <Loader2 size={12} className="spin" /> Running…
          </p>
        )}
      </div>
      {error && <p className="tiny" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="row" style={{ gap: 6 }}>
        <input
          className="input"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void run();
          }}
          placeholder="ls -la"
          aria-label="Run a terminal command in this project"
        />
        <button className="btn btn-sm" onClick={() => void run()} disabled={running || !command.trim()}>
          <Play size={12} /> Run
        </button>
      </div>
    </div>
  );
}
