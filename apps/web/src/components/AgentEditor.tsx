import { useState } from 'react';
import type { AgentSpec, ToolView } from '@hacinghub/shared';
import { ChevronDown, ChevronRight, Copy, Plus, Trash2, Wrench } from 'lucide-react';
import { usePlatform } from '../store';
import { Badge } from './ui';
import { ProviderLogo } from './ProviderLogo';

export function makeAgent(index: number, modelRecordId = ''): AgentSpec {
  return {
    key: `agent-${index}`,
    name: `Agent ${index}`,
    role: '',
    instructions: '',
    modelRecordId,
    tools: ['terminal_exec'],
    permissionMode: 'user_defined',
    deniedTools: [],
    preApprovedTools: [],
    maxToolCalls: 8,
  };
}

function toolTone(tool: ToolView): 'ok' | 'warn' | 'danger' {
  if (tool.sensitivity === 'high') return 'danger';
  if (tool.sensitivity === 'medium') return 'warn';
  return 'ok';
}

export function AgentEditor({
  agents,
  onChange,
  max = 12,
}: {
  agents: AgentSpec[];
  onChange: (agents: AgentSpec[]) => void;
  max?: number;
}) {
  const { models, tools } = usePlatform();
  const [expanded, setExpanded] = useState<string | null>(agents[0]?.key ?? null);
  const enabledModels = models.filter((model) => model.enabled);
  const enabledTools = tools.filter((tool) => tool.enabled);

  const update = (key: string, patch: Partial<AgentSpec>) => {
    onChange(agents.map((agent) => (agent.key === key ? { ...agent, ...patch } : agent)));
  };

  const remove = (key: string) => {
    onChange(agents.filter((agent) => agent.key !== key));
  };

  const duplicate = (key: string) => {
    const source = agents.find((agent) => agent.key === key);
    if (!source || agents.length >= max) return;
    let index = agents.length + 1;
    let newKey = `${source.key}-copy`;
    while (agents.some((agent) => agent.key === newKey)) newKey = `${source.key}-copy-${index++}`;
    onChange([...agents, { ...source, key: newKey, name: `${source.name} copy` }]);
    setExpanded(newKey);
  };

  const add = () => {
    if (agents.length >= max) return;
    const agent = makeAgent(agents.length + 1, enabledModels[0]?.id ?? '');
    onChange([...agents, agent]);
    setExpanded(agent.key);
  };

  const toggleTool = (agent: AgentSpec, slug: string) => {
    update(agent.key, {
      tools: agent.tools.includes(slug)
        ? agent.tools.filter((tool) => tool !== slug)
        : [...agent.tools, slug],
    });
  };

  return (
    <div className="col" style={{ gap: 10 }}>
      {agents.length === 0 && (
        <div className="muted small">No agents yet. Add the first participant to this system.</div>
      )}
      {agents.map((agent, index) => {
        const open = expanded === agent.key;
        const model = enabledModels.find((entry) => entry.id === agent.modelRecordId);
        return (
          <div className="ws-agent-card" key={agent.key}>
            <button
              type="button"
              className="ws-agent-head"
              onClick={() => setExpanded(open ? null : agent.key)}
            >
              <span className="row" style={{ gap: 9, minWidth: 0 }}>
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <ProviderLogo
                  kind={model?.providerKind}
                  modelId={model?.modelId}
                  displayName={model?.displayName}
                  size={26}
                />
                <span style={{ minWidth: 0 }}>
                  <span className="small truncate" style={{ display: 'block', fontWeight: 640 }}>
                    {agent.name || 'Untitled agent'}
                  </span>
                  <span className="tiny dim truncate" style={{ display: 'block' }}>
                    {agent.key} ·{' '}
                    {model?.displayName ?? 'no model'}{' '}
                    · {agent.tools.length} tools
                  </span>
                </span>
              </span>
              <span className="row" style={{ gap: 4 }}>
                <Badge tone={agent.permissionMode === 'agent_decides' ? 'violet' : agent.permissionMode === 'hybrid' ? 'blue' : 'neutral'}>
                  {agent.permissionMode.replace('_', ' ')}
                </Badge>
                <span className="badge">#{index + 1}</span>
              </span>
            </button>
            {open && (
              <div className="ws-agent-body">
                <div className="ws-agent-section">
                  <h5>Identity &amp; model</h5>
                  <div className="form-grid">
                  <div className="field">
                    <label>Name</label>
                    <input
                      className="input"
                      value={agent.name}
                      onChange={(event) => update(agent.key, { name: event.target.value })}
                      maxLength={80}
                    />
                  </div>
                  <div className="field">
                    <label>Key</label>
                    <input
                      className="input mono"
                      value={agent.key}
                      onChange={(event) =>
                        update(agent.key, {
                          key: event.target.value.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60),
                        })
                      }
                      maxLength={60}
                    />
                  </div>
                  <div className="field">
                    <label>Model</label>
                    <select
                      className="select"
                      value={agent.modelRecordId}
                      onChange={(event) => update(agent.key, { modelRecordId: event.target.value })}
                    >
                      <option value="">Select model</option>
                      {enabledModels.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.providerName} / {model.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Permission mode</label>
                    <select
                      className="select"
                      value={agent.permissionMode}
                      onChange={(event) =>
                        update(agent.key, { permissionMode: event.target.value as AgentSpec['permissionMode'] })
                      }
                    >
                      <option value="user_defined">User defined</option>
                      <option value="agent_decides">Agent decides</option>
                      <option value="hybrid">Hybrid</option>
                    </select>
                    <div className="tiny dim mt-8">
                      {agent.permissionMode === 'user_defined'
                        ? 'Only the selected tools are available. Nothing else can be called.'
                        : agent.permissionMode === 'agent_decides'
                          ? 'The agent chooses which selected tools to use. Unselected tools stay blocked.'
                          : 'Selected tools are required capabilities. The agent may choose among them; unselected tools stay blocked.'}
                    </div>
                  </div>
                  <div className="field full">
                    <label>Role</label>
                    <input
                      className="input"
                      value={agent.role}
                      onChange={(event) => update(agent.key, { role: event.target.value })}
                      placeholder="What this agent is responsible for"
                      maxLength={200}
                    />
                  </div>
                  <div className="field full">
                    <label>Instructions</label>
                    <textarea
                      className="textarea"
                      value={agent.instructions}
                      onChange={(event) => update(agent.key, { instructions: event.target.value })}
                      placeholder="Behavior, constraints, output format, escalation rules…"
                      maxLength={50_000}
                    />
                  </div>
                  </div>
                </div>

                <div className="ws-agent-section">
                  <h5>Authorized tools</h5>
                  <div className="row-between" style={{ marginBottom: 7 }}>
                    <span className="small" style={{ fontWeight: 620 }}>
                      <Wrench size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                      Tools this agent may call
                    </span>
                    <span className="tiny dim">{agent.tools.length} selected</span>
                  </div>
                  <div className="chip-list">
                    {enabledTools.map((tool) => {
                      const selected = agent.tools.includes(tool.slug);
                      return (
                        <button
                          key={tool.slug}
                          type="button"
                          className={`badge ${selected ? `badge-${toolTone(tool)}` : ''}`}
                          style={{ cursor: 'pointer', height: 25 }}
                          onClick={() => toggleTool(agent, tool.slug)}
                          title={tool.description}
                        >
                          {selected ? '✓ ' : ''}
                          {tool.name}
                        </button>
                      );
                    })}
                    {enabledTools.length === 0 && <span className="tiny dim">No enabled tools.</span>}
                  </div>
                </div>

                <div className="ws-agent-section">
                  <h5>Limits &amp; approvals</h5>
                  <div className="form-grid">
                  <div className="field">
                    <label>Max tool calls</label>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={100}
                      value={agent.maxToolCalls}
                      onChange={(event) =>
                        update(agent.key, { maxToolCalls: Math.max(0, Number(event.target.value) || 0) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Denied tools</label>
                    <input
                      className="input"
                      value={agent.deniedTools.join(', ')}
                      onChange={(event) =>
                        update(agent.key, {
                          deniedTools: event.target.value
                            .split(',')
                            .map((value) => value.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="comma separated slugs"
                    />
                  </div>
                  <div className="field full">
                    <label>Pre-approved tools</label>
                    <input
                      className="input"
                      value={agent.preApprovedTools.join(', ')}
                      onChange={(event) =>
                        update(agent.key, {
                          preApprovedTools: event.target.value
                            .split(',')
                            .map((value) => value.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Sensitive tools that skip the approval prompt for this agent"
                    />
                  </div>
                  </div>
                </div>

                <div className="row-between mt-12">
                  <span className="tiny dim">
                    Agents cannot grant themselves tools outside this list; the .NET policy engine enforces
                    mode, denials and budgets.
                  </span>
                  <span className="row" style={{ gap: 5 }}>
                    <button className="btn btn-sm" onClick={() => duplicate(agent.key)}>
                      <Copy size={12} /> Duplicate
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => remove(agent.key)}>
                      <Trash2 size={12} /> Remove
                    </button>
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <button className="btn" onClick={add} disabled={agents.length >= max}>
        <Plus size={14} /> Add agent {agents.length >= max ? `(limit ${max})` : ''}
      </button>
    </div>
  );
}
