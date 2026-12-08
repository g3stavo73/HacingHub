import { useState, type FormEvent } from 'react';
import { Plug, Server } from 'lucide-react';
import { ApiError, getApiBase, isStandaloneBuild, normalizeApiBase } from '../api';
import { firebaseAuth } from '../firebase';
import { useAuth, useToast } from '../store';

/** Validate a server origin typed by the user; returns a PT-BR error or null. */
export function validateServerOrigin(value: string): string | null {
  const normalized = normalizeApiBase(value);
  if (!normalized) return 'Informe o endereço do servidor HacingHub.';
  if (!/^https?:\/\/.+/i.test(normalized)) {
    return 'Informe o endereço completo (http:// ou https://) do seu servidor HacingHub.';
  }
  return null;
}

function friendlyConnectError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.message === 'Invalid Firebase ID token') {
      return 'A sessão do provedor expirou ou é inválida. Saia e entre novamente com o provedor.';
    }
    return error.message;
  }
  if (error instanceof TypeError || error instanceof Error) {
    if (/Failed to fetch|NetworkError|Network request failed/i.test(error.message)) {
      return 'Não foi possível falar com esse servidor. Confira o endereço e se a API está no ar.';
    }
    return error.message;
  }
  return 'Não foi possível conectar a esse servidor. Confira o endereço e tente novamente.';
}

interface ServerConnectProps {
  /** Called after the server is saved and the Firebase token is exchanged. */
  onConnected?: () => void;
}

/**
 * The one place a server address is entered: a card that saves the origin
 * once, then exchanges the current Firebase session for a full HacingHub
 * session. Shown on the home page (and in Settings) while no server is
 * connected — never on the critical path of social sign-in.
 */
export function ServerConnect({ onConnected }: ServerConnectProps) {
  const { setServer, disconnectServer, exchangeFirebaseSession, serverConnected } = useAuth();
  const { push } = useToast();
  const [server, setServerInput] = useState(getApiBase());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const validationError = validateServerOrigin(server);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    try {
      setServer(server);
      if (!firebaseAuth.currentUser) {
        setError('Entre com Google, Microsoft ou GitHub primeiro e depois conecte o servidor.');
        return;
      }
      const exchanged = await exchangeFirebaseSession();
      if (!exchanged) {
        setError('O servidor foi salvo, mas não foi possível trocar sua sessão. Tente novamente.');
        return;
      }
      push('success', 'Servidor conectado', 'Sua conta agora tem acesso completo à plataforma.');
      onConnected?.();
    } catch (caught) {
      setError(friendlyConnectError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card card-pad server-connect-card" aria-label="Conectar um servidor HacingHub">
      <div className="row" style={{ gap: 10, marginBottom: 12 }}>
        <div className="tool-icon" style={{ color: 'var(--accent)' }}>
          <Server />
        </div>
        <div>
          <h2 style={{ fontSize: 15 }}>Conecte seu servidor HacingHub</h2>
          <p className="tiny muted" style={{ marginTop: 2 }}>
            Conversas, provedores, agentes e todo o resto vivem no servidor. Informe o endereço uma
            vez — ele fica salvo neste navegador.
          </p>
        </div>
      </div>
      <div className="infra-steps" aria-label="Como funciona">
        <div className="infra-step">
          <span className="infra-step-num">1</span>
          <p>
            <strong>Endereço do servidor</strong>
            A origem da sua API HacingHub; o app chama /api nela.
          </p>
        </div>
        <div className="infra-step">
          <span className="infra-step-num">2</span>
          <p>
            <strong>Sessão social</strong>
            Entre com Google, Microsoft ou GitHub primeiro, se ainda não entrou.
          </p>
        </div>
        <div className="infra-step">
          <span className="infra-step-num">3</span>
          <p>
            <strong>Troca de sessão</strong>
            Sua sessão social vira uma sessão HacingHub completa no servidor.
          </p>
        </div>
      </div>
      <form onSubmit={connect} className="col" style={{ gap: 10 }}>
        <div className="field">
          <label htmlFor="server-connect-address">Endereço do servidor</label>
          <input
            id="server-connect-address"
            className="input mono"
            type="url"
            value={server}
            onChange={(event) => setServerInput(event.target.value)}
            placeholder="https://hub.exemplo.com"
            autoComplete="url"
          />
          <div className="tiny dim" style={{ marginTop: 6 }}>
            A origem da sua API HacingHub; o app chama /api nela. Se você ainda não tem um servidor
            em produção, rode a API localmente ou implante uma e volte aqui.
          </div>
        </div>
        {serverConnected && (
          <div className="tiny muted" style={{ marginTop: 2 }}>
            Servidor conectado: <span className="mono">{getApiBase() || 'origem atual'}</span>
          </div>
        )}
        {error && (
          <div className="login-alert" role="alert" style={{ marginTop: 0 }}>
            {error}
          </div>
        )}
        <div className="row wrap" style={{ gap: 9 }}>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <Plug />}
            {busy ? 'Conectando…' : 'Conectar servidor'}
          </button>
          {serverConnected && isStandaloneBuild() && (
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => {
                disconnectServer();
                setServerInput(getApiBase());
                push('info', 'Servidor desconectado', 'Sua conta social continua conectada.');
              }}
            >
              Desconectar
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
