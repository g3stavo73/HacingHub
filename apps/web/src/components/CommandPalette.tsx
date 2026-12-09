import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Boxes,
  Code2,
  Columns3,
  Download,
  Command,
  Keyboard,
  LayoutDashboard,
  MessagesSquare,
  Plug,
  Plus,
  Search,
  Settings,
  Swords,
  TerminalSquare,
  Workflow,
  Wrench,
} from 'lucide-react';
import { usePlatform } from '../store';
import { timeAgo } from '../lib/format';

interface PaletteAction {
  label: string;
  hint: string;
  to?: string;
  icon: typeof LayoutDashboard;
  group: string;
  keywords?: string;
  onSelect?: 'shortcuts';
}

const ACTIONS: PaletteAction[] = [
  { label: 'Home', hint: 'Workspace command center', to: '/', icon: LayoutDashboard, group: 'Go to' },
  { label: 'Chat', hint: 'Independent model conversations', to: '/chat', icon: MessagesSquare, group: 'Go to' },
  { label: 'Arena', hint: 'One prompt, many models', to: '/compare', icon: Swords, group: 'Go to' },
  { label: 'Orchestra', hint: 'Coordinate a multi-agent run', to: '/orchestrate', icon: Workflow, group: 'Go to' },
  { label: 'Agent systems', hint: 'Design agent architectures', to: '/systems', icon: Boxes, group: 'Go to' },
  { label: 'Tools & integrations', hint: 'Catalog, approvals and execution', to: '/tools', icon: Wrench, group: 'Go to' },
  { label: 'IDE', hint: 'Code with agents in the built-in editor', to: '/ide', icon: Code2, group: 'Go to' },
  { label: 'Providers & models', hint: 'Models and connection methods', to: '/providers', icon: Plug, group: 'Go to' },
  { label: 'Terminal', hint: 'Real workspace command execution', to: '/terminal', icon: TerminalSquare, group: 'Go to' },
  { label: 'Usage', hint: 'Tokens, requests and spend', to: '/usage', icon: LayoutDashboard, group: 'Go to' },
  { label: 'Customize', hint: 'Account, theme and search', to: '/settings', icon: Settings, group: 'Go to' },
  { label: 'Get HacingHub', hint: 'CLI, desktop, Android and web', to: '/download/app', icon: Download, group: 'Go to' },
  {
    label: 'New conversation',
    hint: 'Start a chat with any model',
    to: '/chat?new=1',
    icon: Plus,
    group: 'Create',
    keywords: 'chat message',
  },
  {
    label: 'New comparison',
    hint: 'Run one prompt across models',
    to: '/compare?new=1',
    icon: Columns3,
    group: 'Create',
    keywords: 'evaluate benchmark',
  },
  {
    label: 'Connect a provider',
    hint: 'API key, Hugging Face account or local endpoint',
    to: '/providers?new=1',
    icon: Plug,
    group: 'Create',
    keywords: 'model api oauth ollama huggingface',
  },
  {
    label: 'Add an integration',
    hint: 'Register an HTTP, MCP or CLI service in Agent Tools',
    to: '/tools?section=integrations',
    icon: Wrench,
    group: 'Create',
    keywords: 'mcp cli http agent',
  },
  {
    label: 'Open terminal',
    hint: 'Run a command in your workspace',
    to: '/terminal?new=1',
    icon: TerminalSquare,
    group: 'Create',
    keywords: 'shell bash command',
  },
  {
    label: 'New agent system',
    hint: 'Open the custom architecture builder',
    to: '/systems/new',
    icon: Boxes,
    group: 'Create',
    keywords: 'agents graph',
  },
  {
    label: 'Keyboard shortcuts',
    hint: 'Every shortcut in one place',
    icon: Keyboard,
    group: 'Help',
    onSelect: 'shortcuts',
    keywords: 'keys help',
  },
];

export function CommandPalette({
  open,
  onClose,
  onShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  onShortcuts: () => void;
}) {
  const navigate = useNavigate();
  const { stats } = usePlatform();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const actions = useMemo<PaletteAction[]>(() => {
    const recent = (stats?.recentConversations ?? []).slice(0, 4).map((conversation) => ({
      label: conversation.title,
      hint: `Recent conversation · ${timeAgo(conversation.updated_at)}`,
      to: `/chat?c=${conversation.id}`,
      icon: MessagesSquare,
      group: 'Recent',
      keywords: 'conversation thread',
    }));
    return [...ACTIONS, ...recent];
  }, [stats]);

  const results = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return actions;
    return actions.filter((action) =>
      `${action.label} ${action.hint} ${action.group} ${action.keywords ?? ''}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [actions, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelected(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelected((current) => (results.length ? Math.min(results.length - 1, current + 1) : 0));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelected((current) => Math.max(0, current - 1));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const action = results[selected];
        if (!action) return;
        onClose();
        if (action.onSelect === 'shortcuts') onShortcuts();
        else if (action.to) navigate(action.to);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, results, selected, navigate, onClose, onShortcuts]);

  if (!open) return null;
  const groups = Array.from(new Set(results.map((action) => action.group)));

  return (
    <div className="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-search">
          <Search size={17} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            placeholder="Search pages and actions…"
            aria-label="Search commands"
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-body" role="listbox" aria-label="Commands">
          {groups.map((group) => (
            <div key={group} className="palette-group">
              <div className="palette-label">{group}</div>
              {results
                .filter((action) => action.group === group)
                .map((action) => {
                  const index = results.indexOf(action);
                  const Icon = action.icon;
                  return (
                    <button
                      key={`${action.group}-${action.label}`}
                      className={`palette-item ${index === selected ? 'active' : ''}`}
                      role="option"
                      aria-selected={index === selected}
                      onMouseEnter={() => setSelected(index)}
                      onClick={() => {
                        onClose();
                        if (action.onSelect === 'shortcuts') onShortcuts();
                        else if (action.to) navigate(action.to);
                      }}
                    >
                      <span className="palette-icon">
                        <Icon size={16} />
                      </span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="palette-item-title">{action.label}</span>
                        <span className="palette-item-hint">{action.hint}</span>
                      </span>
                      <ArrowRight size={14} className="palette-arrow" />
                    </button>
                  );
                })}
            </div>
          ))}
          {results.length === 0 && (
            <div className="palette-empty">
              <Command size={18} />
              <span>No command matches “{query}”.</span>
            </div>
          )}
        </div>
        <div className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>?</kbd> shortcuts
          </span>
          <span className="grow" />
          <span>HacingHub command bar</span>
        </div>
      </div>
    </div>
  );
}
