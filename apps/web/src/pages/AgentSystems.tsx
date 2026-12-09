import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Boxes,
  Copy,
  Download,
  FileUp,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type { AgentSystemView } from '@hacinghub/shared';
import { api, downloadFile } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';
import { timeAgo } from '../lib/format';
import { ProviderLogo } from '../components/ProviderLogo';

export function AgentSystems() {
  const { push } = useToast();
  const { models } = usePlatform();
  const { serverConnected } = useAuth();
  const navigate = useNavigate();
  const [systems, setSystems] = useState<AgentSystemView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);

  const load = useCallback(async () => {
    if (!serverConnected) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSystems(await api<AgentSystemView[]>('/agent-systems'));
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }, [serverConnected]);

  useEffect(() => {
    void load();
  }, [load]);

  const duplicate = async (system: AgentSystemView) => {
    try {
      const copy = await api<AgentSystemView>(`/agent-systems/${system.id}/duplicate`, { method: 'POST' });
      await load();
      push('success', 'System duplicated', copy.name);
    } catch (caught) {
      setError(caught);
    }
  };

  const remove = async (system: AgentSystemView) => {
    if (!window.confirm(`Delete “${system.name}” and its configuration?`)) return;
    try {
      await api(`/agent-systems/${system.id}`, { method: 'DELETE' });
      await load();
      push('success', 'System deleted');
    } catch (caught) {
      setError(caught);
    }
  };

  const exportSystem = async (system: AgentSystemView) => {
    try {
      await downloadFile(`/agent-systems/${system.id}/export`, `${system.name.replace(/\s+/g, '-').toLowerCase()}.json`);
    } catch (caught) {
      setError(caught);
    }
  };

  const importSystem = async () => {
    setImporting(true);
    try {
      const parsed = JSON.parse(importText) as { name?: string; description?: string; config?: unknown };
      if (!parsed.config) throw new Error('The JSON must contain a config object');
      const created = await api<AgentSystemView>('/agent-systems/import', {
        method: 'POST',
        body: {
          name: parsed.name ?? 'Imported agent system',
          description: parsed.description ?? '',
          config: parsed.config,
        },
      });
      setImportOpen(false);
      setImportText('');
      await load();
      push('success', 'System imported', created.name);
      navigate(`/systems/${created.id}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setImporting(false);
    }
  };

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Build · Agent systems"
          title="Agent systems"
          description="Build and run custom agent systems once a server is connected."
        />
        <ServerRequired
          page="Agent systems"
          description="Custom agent systems are stored and executed on a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Build · Agent systems"
        title="Your agent architectures"
        description="Build systems that do not have to look like anyone else's: arbitrary agents, edges, tools, review loops, failure policies and budgets. Save, duplicate, export and re-run them."
        actions={
          <>
            <button className="btn" onClick={() => setImportOpen(true)}>
              <FileUp /> Import system
            </button>
            <button className="btn btn-primary" onClick={() => navigate('/systems/new')}>
              <Plus /> New agent system
            </button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void load()} />
        </div>
      )}

      {loading ? (
        <div className="grid grid-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="skeleton" style={{ height: 190 }} />
          ))}
        </div>
      ) : systems.length ? (
        <div className="grid grid-3">
          {systems.map((system) => {
            const config = system.config;
            const byId = new Map(models.map((model) => [model.id, model]));
            return (
              <div className="card reveal" key={system.id}>
                <div className="card-body col" style={{ gap: 11 }}>
                  <div className="row-between" style={{ alignItems: 'flex-start' }}>
                    <div className="provider-logo-stack">
                      {config.agents.slice(0, 4).map((agent) => {
                        const model = byId.get(agent.modelRecordId);
                        return (
                          <ProviderLogo
                            key={agent.key}
                            kind={model?.providerKind}
                            modelId={model?.modelId}
                            displayName={model?.displayName}
                            size={34}
                          />
                        );
                      })}
                      {config.agents.length > 4 && <Badge>+{config.agents.length - 4}</Badge>}
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      <Badge tone="violet">v{system.version}</Badge>
                      <Badge tone="blue">{config.topology}</Badge>
                    </div>
                  </div>
                  <div>
                    <h3 className="truncate" style={{ fontSize: 15 }}>
                      {system.name}
                    </h3>
                    <p className="tiny muted" style={{ minHeight: 32 }}>
                      {system.description || 'No description'}
                    </p>
                  </div>
                  <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                    <Badge>
                      <Users size={10} /> {config.agents.length} agents
                    </Badge>
                    <Badge>{config.edges.length} edges</Badge>
                    <Badge>{config.maxHops} max hops</Badge>
                    {config.review.enabled && <Badge tone="warn">review loop</Badge>}
                  </div>
                  <div className="ws-sys-agents">
                    {config.agents.slice(0, 4).map((agent) => {
                      const model = byId.get(agent.modelRecordId);
                      return (
                        <div className="ws-sys-agent-row" key={agent.key}>
                          <span className="truncate" style={{ fontWeight: 600 }}>
                            {agent.name}
                          </span>
                          <span className="tiny dim truncate">
                            {agent.role || agent.key} · {model?.displayName ?? 'no model'}
                          </span>
                        </div>
                      );
                    })}
                    {config.agents.length > 4 && (
                      <span className="tiny dim">+{config.agents.length - 4} more agents</span>
                    )}
                  </div>
                  <div className="row-between">
                    <span className="tiny dim">updated {timeAgo(system.updatedAt)}</span>
                    <span className="row" style={{ gap: 2 }}>
                      <button className="icon-btn" title="Duplicate" onClick={() => void duplicate(system)}>
                        <Copy />
                      </button>
                      <button className="icon-btn" title="Export" onClick={() => void exportSystem(system)}>
                        <Download />
                      </button>
                      <button className="icon-btn" title="Delete" onClick={() => void remove(system)}>
                        <Trash2 />
                      </button>
                    </span>
                  </div>
                  <button
                    className="btn"
                    onClick={() => navigate(`/systems/${system.id}`)}
                    style={{ width: '100%' }}
                  >
                    Open builder <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <EmptyState
            icon={<Boxes />}
            title="No custom agent systems yet"
            description="Design a centralized team, a decentralized mesh, a hierarchy or something entirely your own. The builder supports arbitrary edges and per-agent tools."
            action={
              <button className="btn btn-primary" onClick={() => navigate('/systems/new')}>
                <Sparkles /> Create the first system
              </button>
            }
          />
        </div>
      )}

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import agent system"
        wide
        footer={
          <>
            <button className="btn" onClick={() => setImportOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void importSystem()} disabled={!importText.trim() || importing}>
              {importing ? <span className="spinner" /> : 'Import system'}
            </button>
          </>
        }
      >
        <Field label="hacinghub.agent-system/v1 JSON" hint="paste an exported system">
          <textarea
            className="textarea mono"
            style={{ minHeight: 260, fontSize: 11.5 }}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
            placeholder='{"format":"hacinghub.agent-system/v1","name":"…","config":{…}}'
          />
        </Field>
      </Modal>
    </>
  );
}
