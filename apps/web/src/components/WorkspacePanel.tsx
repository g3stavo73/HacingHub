import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  Code2,
  Copy,
  FileCode2,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';
import { Badge, EmptyState, Spinner } from './ui';

interface IdeTreeEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number | null;
  editable: boolean;
  children?: IdeTreeEntry[];
}

interface WorkspaceInfo {
  root: string;
  name: string;
  branch: string | null;
  isRepo: boolean;
  absolutePath: string;
}

interface WorkspacePanelProps {
  /** Conversation project slug; files live in `projects/<slug>`. */
  project: string | null;
  /** Insert a workspace-relative path into the composer. */
  onInsertPath: (path: string) => void;
}

function scopeFor(project: string | null): string {
  return project ? `projects/${project}` : '';
}

function TreeList({
  entries,
  depth,
  selected,
  onSelect,
}: {
  entries: IdeTreeEntry[];
  depth: number;
  selected: string | null;
  onSelect: (entry: IdeTreeEntry) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <>
      {entries.map((entry) => {
        const expanded = open[entry.path] ?? depth < 1;
        return (
          <div key={entry.path}>
            <button
              type="button"
              className={`workspace-entry ${selected === entry.path ? 'active' : ''}`}
              style={{ paddingLeft: 8 + depth * 12 }}
              onClick={() => {
                if (entry.type === 'directory') {
                  setOpen((current) => ({ ...current, [entry.path]: !expanded }));
                } else {
                  onSelect(entry);
                }
              }}
            >
              {entry.type === 'directory' ? (
                expanded ? (
                  <FolderOpen size={13} />
                ) : (
                  <Folder size={13} />
                )
              ) : (
                <FileCode2 size={13} />
              )}
              <span className="truncate">{entry.name}</span>
              {entry.type === 'directory' && (
                <ChevronRight
                  size={11}
                  className="dim"
                  style={{ marginLeft: 'auto', transform: expanded ? 'rotate(90deg)' : undefined }}
                />
              )}
            </button>
            {entry.type === 'directory' && expanded && entry.children && (
              <TreeList entries={entry.children} depth={depth + 1} selected={selected} onSelect={onSelect} />
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * Chat-side view of the same workspace the file tools and IDE use.
 * With a project set it scopes to `projects/<slug>`; without one it shows
 * the whole workspace. Paths are relative to the workspace so an agent can
 * use them directly.
 */
export function WorkspacePanel({ project, onInsertPath }: WorkspacePanelProps) {
  const root = scopeFor(project);
  const [tree, setTree] = useState<IdeTreeEntry[]>([]);
  const [info, setInfo] = useState<WorkspaceInfo | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSelected(null);
    setPreview('');
    try {
      const [entries, details] = await Promise.all([
        api<IdeTreeEntry[]>(`/ide/tree?root=${encodeURIComponent(root)}`),
        api<WorkspaceInfo>(`/ide/info?root=${encodeURIComponent(root)}`),
      ]);
      setTree(entries);
      setInfo(details);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, [root]);

  useEffect(() => {
    void load();
  }, [load]);

  const openFile = async (entry: IdeTreeEntry) => {
    if (!entry.editable) {
      setSelected(entry.path);
      setPreview('Binary or unsupported file. Use the IDE or the terminal for this file.');
      return;
    }
    try {
      const file = await api<{ content: string }>(
        `/ide/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(entry.path)}`,
      );
      setSelected(entry.path);
      setPreview(file.content);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const workspacePath = selected ? (root ? `${root}/${selected}` : selected) : '';

  return (
    <div className="workspace-panel">
      <div className="row-between" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 6, minWidth: 0 }}>
          <Folder size={13} style={{ color: 'var(--accent)' }} />
          <span className="small truncate" style={{ fontWeight: 640 }}>
            {info?.name ?? (project ?? 'workspace')}
          </span>
          {info?.branch && <Badge tone="neutral">{info.branch}</Badge>}
        </div>
        <button className="icon-btn" title="Refresh files" onClick={() => void load()}>
          <RefreshCw size={12} />
        </button>
      </div>

      {!project && (
        <p className="tiny dim" style={{ marginTop: 6 }}>
          No project folder yet. Set one in the Inspector to group this thread&apos;s files under
          <code> projects/&lt;name&gt;</code>. The whole workspace is shown meanwhile.
        </p>
      )}

      {error && <p className="tiny" style={{ color: 'var(--danger)', marginTop: 6 }}>{error}</p>}

      <div className="workspace-tree">
        {loading ? (
          <Spinner label="Loading files" />
        ) : tree.length ? (
          <TreeList entries={tree} depth={0} selected={selected} onSelect={(entry) => void openFile(entry)} />
        ) : (
          <EmptyState
            icon={<FolderPlus />}
            title="No files yet"
            description="Agents and the terminal create files here. New files also appear in the IDE."
          />
        )}
      </div>

      {selected && (
        <div className="workspace-preview">
          <div className="row-between" style={{ gap: 6 }}>
            <code className="tiny truncate" title={workspacePath}>
              {workspacePath}
            </code>
            <div className="row" style={{ gap: 4 }}>
              <button
                className="icon-btn"
                title="Copy path"
                onClick={() => void navigator.clipboard?.writeText(workspacePath)}
              >
                <Copy size={12} />
              </button>
              <button
                className="icon-btn"
                title="Insert path into the message"
                onClick={() => onInsertPath(workspacePath)}
              >
                <Code2 size={12} />
              </button>
            </div>
          </div>
          <pre className="workspace-file">{preview.slice(0, 4000)}</pre>
        </div>
      )}

      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <Link className="btn btn-sm" to={`/ide${root ? `?root=${encodeURIComponent(root)}` : ''}`}>
          <FolderOpen size={12} /> Open in IDE
        </Link>
        <Link className="btn btn-sm" to={`/terminal?new=1${root ? `&root=${encodeURIComponent(root)}` : ''}`}>
          <Code2 size={12} /> Terminal
        </Link>
        {info && (
          <a
            className="btn btn-sm"
            href={`vscode://file${encodeURI(info.absolutePath)}${selected ? `/${encodeURI(selected)}` : ''}`}
            title="Only works when the server runs on this machine and VS Code is installed"
          >
            <Code2 size={12} /> VS Code
          </a>
        )}
      </div>
    </div>
  );
}
