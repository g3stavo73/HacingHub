import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, FileCode2, FilePlus2, Folder, FolderOpen, RefreshCw, Save } from 'lucide-react';
import { ApiError, api } from '../api';
import { useAuth, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, PageHead, Spinner } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';

/**
 * IDE — in-app code editor for the agent workspace.
 *
 * Files live in the signed-in user's private workspace
 * (`<dataDir>/workspace/<userId>`), the same workspace the file tools
 * (`file_search`, `file_read`, `file_write`) use. Edits made here are the
 * user's own action and need no approval. Agent edits never come through
 * this page: agents write files only via the `file_write` tool, which is
 * high-sensitivity and approval-gated.
 *
 * Honest limits: plain text editor (no syntax highlighting, no
 * IntelliSense, no terminal/PTY inside the editor, no hosted sync).
 * It is not a full VS Code.
 */

interface IdeTreeEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number | null;
  editable: boolean;
  children?: IdeTreeEntry[];
}

interface IdeFile {
  path: string;
  size: number;
  content: string;
}

function TreeNode({
  entry,
  depth,
  selected,
  onSelect,
}: {
  entry: IdeTreeEntry;
  depth: number;
  selected: string | null;
  onSelect: (entry: IdeTreeEntry) => void;
}) {
  const [open, setOpen] = useState(depth < 2);
  if (entry.type === 'directory') {
    return (
      <div>
        <button
          type="button"
          className="btn btn-sm"
          style={{
            display: 'flex',
            width: '100%',
            justifyContent: 'flex-start',
            gap: 6,
            paddingLeft: 8 + depth * 14,
            background: 'transparent',
            border: 'none',
            boxShadow: 'none',
          }}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <FolderOpen size={14} /> : <Folder size={14} />}
          <span className="truncate">{entry.name}</span>
          <ChevronRight size={12} className="dim" style={{ transform: open ? 'rotate(90deg)' : undefined }} />
        </button>
        {open && entry.children?.map((child) => (
          <TreeNode key={child.path} entry={child} depth={depth + 1} selected={selected} onSelect={onSelect} />
        ))}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-sm"
      style={{
        display: 'flex',
        width: '100%',
        justifyContent: 'flex-start',
        gap: 6,
        paddingLeft: 8 + depth * 14,
        background: selected === entry.path ? 'var(--bg-soft)' : 'transparent',
        border: 'none',
        boxShadow: 'none',
      }}
      onClick={() => onSelect(entry)}
      title={entry.editable ? entry.path : `${entry.path} — not editable in the IDE`}
    >
      <FileCode2 size={14} />
      <span className="truncate">{entry.name}</span>
      {!entry.editable && <Badge tone="neutral">binary</Badge>}
    </button>
  );
}

export function IDE() {
  const { push } = useToast();
  const { serverConnected } = useAuth();
  const [searchParams] = useSearchParams();
  const root = searchParams.get('root') ?? '';
  const [tree, setTree] = useState<IdeTreeEntry[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newPath, setNewPath] = useState('');

  const dirty = content !== savedContent;

  const loadTree = useCallback(async () => {
    if (!serverConnected) {
      setLoadingTree(false);
      return;
    }
    setLoadingTree(true);
    try {
      setTree(await api<IdeTreeEntry[]>(`/ide/tree?root=${encodeURIComponent(root)}`));
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoadingTree(false);
    }
  }, [serverConnected, root]);

  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  const openFile = useCallback(
    async (path: string) => {
      if (dirty && !window.confirm('You have unsaved changes. Discard them and open another file?')) return;
      setLoadingFile(true);
      setError(null);
      try {
        const file = await api<IdeFile>(
          `/ide/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`,
        );
        setSelectedPath(file.path);
        setContent(file.content);
        setSavedContent(file.content);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 400) {
          push('error', 'Cannot open this file', caught.message);
        } else {
          setError(caught);
        }
      } finally {
        setLoadingFile(false);
      }
    },
    [dirty, push, root],
  );

  const selectEntry = (entry: IdeTreeEntry) => {
    if (!entry.editable) {
      push('info', 'Not editable in the IDE', 'Only text files up to 1 MB can be opened here.');
      return;
    }
    void openFile(entry.path);
  };

  const save = async () => {
    if (!selectedPath) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/ide/file`, { method: 'PUT', body: { path: selectedPath, content, root } });
      setSavedContent(content);
      push('success', 'Saved', selectedPath);
      await loadTree();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  const createFile = () => {
    const path = newPath.trim().replace(/^\/+/, '');
    if (!path) return;
    if (dirty && !window.confirm('You have unsaved changes. Discard them and start a new file?')) return;
    setSelectedPath(path);
    setContent('');
    setSavedContent('');
    setNewPath('');
    setError(null);
  };

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Infrastructure · Agent tools · IDE"
          title="IDE"
          description="The workspace editor needs a HacingHub server."
        />
        <ServerRequired
          page="IDE"
          description="The IDE edits the private workspace stored on a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Infrastructure · Agent tools · IDE"
        title="IDE"
        description="Edit the agent workspace — the same private files the file tools read and write. Your edits here are your own action; agent edits always go through the approval-gated file_write tool."
        actions={
          <button className="btn" onClick={() => void loadTree()}>
            <RefreshCw size={14} /> Refresh files
          </button>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void loadTree()} />
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '300px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        <aside className="card">
          <div className="card-head">
            <h3>Workspace files</h3>
            <Badge>{tree.length}</Badge>
          </div>
          <div className="card-body col" style={{ gap: 10 }}>
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input mono"
                value={newPath}
                onChange={(event) => setNewPath(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') createFile();
                }}
                placeholder="notes/new-file.md"
                aria-label="New file path"
                style={{ fontSize: 12 }}
              />
              <button className="btn btn-sm" onClick={createFile} disabled={!newPath.trim()} title="New file">
                <FilePlus2 size={13} /> New
              </button>
            </div>
            {loadingTree ? (
              <div style={{ padding: 12 }}>
                <Spinner label="Loading files" />
              </div>
            ) : tree.length ? (
              <div className="col" style={{ gap: 2 }}>
                {tree.map((entry) => (
                  <TreeNode key={entry.path} entry={entry} depth={0} selected={selectedPath} onSelect={selectEntry} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<FileCode2 />}
                title="Workspace is empty"
                description="Create a file above, or let an agent write one with the file_write tool (approval-gated)."
              />
            )}
            <div className="tiny dim">
              Text files up to 1 MB. Hidden files and folders are not shown.
            </div>
          </div>
        </aside>

        <section className="card">
          <div className="card-head">
            <h3 className="mono" style={{ fontSize: 13 }}>
              {selectedPath ?? 'No file open'}
            </h3>
            <div className="row" style={{ gap: 6 }}>
              {selectedPath && dirty && <Badge tone="warn">unsaved changes</Badge>}
              <button className="btn btn-sm btn-primary" onClick={() => void save()} disabled={!selectedPath || !dirty || saving}>
                {saving ? <span className="spinner" /> : <Save size={12} />} Save
              </button>
            </div>
          </div>
          <div className="card-body" style={{ padding: 0, display: 'flex', flex: 1, minHeight: 0 }}>
            {loadingFile ? (
              <div style={{ padding: 18 }}>
                <Spinner label="Loading file" />
              </div>
            ) : selectedPath ? (
              <textarea
                className="textarea mono"
                value={content}
                onChange={(event) => setContent(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === 's') {
                    event.preventDefault();
                    void save();
                  }
                }}
                spellCheck={false}
                aria-label={`Editing ${selectedPath}`}
                style={{ flex: 1, minHeight: 480, border: 'none', borderRadius: 0, resize: 'vertical', fontSize: 12.5, lineHeight: 1.6 }}
              />
            ) : (
              <div style={{ padding: 18, width: '100%' }}>
                <EmptyState
                  icon={<FileCode2 />}
                  title="Pick a file to edit"
                  description="Choose a text file from the workspace tree, or create a new one. Ctrl/Cmd+S saves."
                />
              </div>
            )}
          </div>
          <div className="card-body" style={{ borderTop: '1px solid var(--border)' }}>
            <div className="tiny muted">
              Plain text editor — no syntax highlighting, no terminal, no hosted sync. Agent edits to
              these files always require your approval first (file_write tool).
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
