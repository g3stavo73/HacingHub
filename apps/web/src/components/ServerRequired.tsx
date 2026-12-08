import { Link } from 'react-router-dom';
import { ChevronRight, Plug, Server } from 'lucide-react';
import { ServerConnect } from './ServerConnect';

interface ServerRequiredProps {
  /** What needs the server, e.g. "Conversations". */
  page: string;
  /** One sentence about what works without a server. */
  description?: string;
}

/**
 * Shown instead of an API-backed page when no server is configured.
 *
 * Before 0.6.5 these pages called `/api/...` anyway; on the static Pages
 * build that hit the host's HTML 404 page and surfaced as
 * "Request failed with HTTP 404". The guard is the fix: no request, no
 * error banner, and the optional server address stays behind "Avançado".
 */
export function ServerRequired({ page, description }: ServerRequiredProps) {
  return (
    <section className="card card-pad server-required" aria-label={`${page} needs a server`}>
      <div className="row" style={{ gap: 10, marginBottom: 10 }}>
        <div className="tool-icon" style={{ color: 'var(--accent)' }}>
          <Server />
        </div>
        <div className="grow" style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: 16 }}>{page} needs a HacingHub server</h2>
          <p className="small muted" style={{ marginTop: 4 }}>
            {description ??
              'Real models, providers, agents, the terminal and the IDE run on a HacingHub server. The dashboard demo still works in this browser with no server.'}
          </p>
        </div>
      </div>
      <p className="tiny muted">
        You are not blocked: the demo on the home page runs in your browser. A server is only
        needed for real provider calls and agent execution.
      </p>
      <div className="row wrap" style={{ gap: 9, marginTop: 12 }}>
        <Link className="btn btn-sm btn-primary" to="/">
          <Plug size={12} /> Back to the demo
        </Link>
      </div>
      <details className="server-advanced" style={{ marginTop: 12 }}>
        <summary className="small" style={{ cursor: 'pointer' }}>
          <ChevronRight size={12} style={{ verticalAlign: 'middle' }} /> Avançado — usar meu
          próprio servidor (self-hosted)
        </summary>
        <div style={{ marginTop: 12 }}>
          <ServerConnect />
        </div>
      </details>
    </section>
  );
}
