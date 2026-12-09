import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bot,
  FolderCog,
  MessageSquarePlus,
  MessagesSquare,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  TriangleAlert,
  User,
} from 'lucide-react';
import type {
  ConversationDetail,
  ConversationView,
  MessageView,
  ModelView,
} from '@hacinghub/shared';
import { api, downloadFile, streamSse } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { Badge, CopyButton, EmptyState, ErrorBanner, Field, Modal, Spinner, StatusBadge } from '../components/ui';
import { Markdown } from '../components/Markdown';
import { ProviderLogo } from '../components/ProviderLogo';
import { ReasoningBlock } from '../components/ReasoningBlock';
import { WorkspacePanel } from '../components/WorkspacePanel';
import { ChatTerminal } from '../components/ChatTerminal';
import { ServerRequired } from '../components/ServerRequired';
import { formatCost, formatMs, formatNumber, timeAgo } from '../lib/format';

interface NewConversationForm {
  title: string;
  modelRecordId: string;
  systemPrompt: string;
  temperature: string;
  project: string;
}

const DEFAULT_FORM: NewConversationForm = {
  title: '',
  modelRecordId: '',
  systemPrompt: '',
  temperature: '0.7',
  project: '',
};

const DENSE_MODE_KEY = 'hacinghub.chat.dense';
const PROMO_DISMISSED_KEY = 'hacinghub.chat.promo-dismissed';

export function MultiChat() {
  const { models, providers, refreshModels } = usePlatform();
  const { push } = useToast();
  const { user, serverConnected } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('c');
  const newRequested = searchParams.get('new') === '1';
  const [conversations, setConversations] = useState<ConversationView[]>([]);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [composer, setComposer] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamReasoning, setStreamReasoning] = useState('');
  const [busy, setBusy] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState<NewConversationForm>(DEFAULT_FORM);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [paramsDraft, setParamsDraft] = useState({ temperature: '0.7', topP: '1', maxTokens: '' });
  const [systemDraft, setSystemDraft] = useState('');
  const [projectDraft, setProjectDraft] = useState('');
  const [paramsSaving, setParamsSaving] = useState(false);
  const [denseMode, setDenseMode] = useState(() => localStorage.getItem(DENSE_MODE_KEY) === '1');
  const [promoDismissed, setPromoDismissed] = useState(
    () => localStorage.getItem(PROMO_DISMISSED_KEY) === '1',
  );
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const enabledModels = useMemo(() => models.filter((model) => model.enabled), [models]);

  const refreshList = useCallback(async () => {
    if (!serverConnected) {
      setLoadingList(false);
      return [];
    }
    setLoadingList(true);
    try {
      const list = await api<ConversationView[]>(`/conversations${showArchived ? '?archived=true' : ''}`);
      setConversations(list);
      return list;
    } catch (caught) {
      setError(caught);
      return [];
    } finally {
      setLoadingList(false);
    }
  }, [showArchived, serverConnected]);

  const loadConversation = useCallback(async (id: string) => {
    if (!serverConnected) {
      setLoadingDetail(false);
      return;
    }
    setLoadingDetail(true);
    setError(null);
    try {
      const conversation = await api<ConversationDetail>(`/conversations/${id}`);
      setDetail(conversation);
      setParamsDraft({
        temperature: String(conversation.params.temperature ?? 0.7),
        topP: String(conversation.params.topP ?? 1),
        maxTokens: conversation.params.maxTokens ? String(conversation.params.maxTokens) : '',
      });
      setSystemDraft(conversation.systemPrompt);
      setProjectDraft(conversation.project ?? '');
      setStreamText('');
      setStreamReasoning('');
    } catch (caught) {
      setError(caught);
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [serverConnected]);

  useEffect(() => {
    if (!newRequested) return;
    setNewOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [newRequested, searchParams, setSearchParams]);

  useEffect(() => {
    if (!serverConnected) return;
    void refreshList();
  }, [refreshList, serverConnected]);

  useEffect(() => {
    if (!serverConnected) return;
    if (selectedId) void loadConversation(selectedId);
    else setDetail(null);
  }, [selectedId, loadConversation, serverConnected]);

  useEffect(() => {
    localStorage.setItem(DENSE_MODE_KEY, denseMode ? '1' : '0');
  }, [denseMode]);

  useEffect(() => {
    if (window.matchMedia('(max-width: 1040px)').matches) return;
    if (!selectedId && !loadingList && conversations[0]) {
      setSearchParams({ c: conversations[0].id }, { replace: true });
    }
  }, [conversations, loadingList, selectedId, setSearchParams]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [detail?.messages.length, streamText, streamReasoning]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter(
      (conversation) =>
        conversation.title.toLowerCase().includes(query) ||
        (conversation.model?.displayName ?? '').toLowerCase().includes(query),
    );
  }, [conversations, search]);

  const { recent, older } = useMemo(() => {
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return {
      recent: filtered.filter(
        (conversation) => new Date(conversation.lastMessageAt ?? conversation.updatedAt).getTime() >= weekAgo,
      ),
      older: filtered.filter(
        (conversation) => new Date(conversation.lastMessageAt ?? conversation.updatedAt).getTime() < weekAgo,
      ),
    };
  }, [filtered]);

  const renderConversation = (conversation: ConversationView) => (
    <div
      key={conversation.id}
      className={`conv-item ${conversation.id === selectedId ? 'active' : ''}`}
      onClick={() => setSearchParams({ c: conversation.id })}
    >
      <div className="row" style={{ gap: 6 }}>
        {conversation.pinned && <Pin size={11} style={{ color: 'var(--accent)' }} />}
        {conversation.model && (
          <ProviderLogo
            kind={conversation.model.providerKind}
            modelId={conversation.model.modelId}
            displayName={conversation.model.displayName}
            size={16}
          />
        )}
        <span className="conv-item-title grow">{conversation.title}</span>
      </div>
      <span className="conv-item-meta">
        {conversation.model?.displayName ?? 'No model'} · {conversation.messageCount} msg ·{' '}
        {timeAgo(conversation.lastMessageAt ?? conversation.updatedAt)}
      </span>
    </div>
  );

  const totals = useMemo(() => {
    const messages = detail?.messages ?? [];
    return messages.reduce(
      (acc, message) => {
        acc.tokens += message.usage?.totalTokens ?? 0;
        acc.cost += message.costUsd ?? 0;
        return acc;
      },
      { tokens: 0, cost: 0 },
    );
  }, [detail]);

  const createConversation = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        title: form.title.trim() || undefined,
        modelRecordId: form.modelRecordId || undefined,
        systemPrompt: form.systemPrompt || undefined,
        project: form.project.trim() || undefined,
        params: { temperature: Number(form.temperature) || 0.7 },
      };
      const created = await api<ConversationView>('/conversations', { method: 'POST', body });
      setNewOpen(false);
      setForm(DEFAULT_FORM);
      await refreshList();
      setSearchParams({ c: created.id });
      push('success', 'Conversation created', created.title);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const patchConversation = async (patch: Record<string, unknown>): Promise<boolean> => {
    if (!detail) return false;
    try {
      await api(`/conversations/${detail.id}`, { method: 'PATCH', body: patch });
      if (patch.archived !== undefined) {
        if (showArchived && patch.archived === false) setShowArchived(false);
        setSearchParams({});
        setDetail(null);
      } else {
        await loadConversation(detail.id);
      }
      await refreshList();
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    }
  };

  const saveParams = async () => {
    if (!detail) return;
    setParamsSaving(true);
    try {
      const saved = await patchConversation({
        params: {
          temperature: Number(paramsDraft.temperature),
          topP: Number(paramsDraft.topP),
          maxTokens: paramsDraft.maxTokens ? Number(paramsDraft.maxTokens) : undefined,
        },
        systemPrompt: systemDraft,
        modelRecordId: detail.modelRecordId ?? undefined,
      });
      if (saved) push('success', 'Conversation settings saved');
    } finally {
      setParamsSaving(false);
    }
  };

  const saveProject = async () => {
    if (!detail) return;
    const value = projectDraft.trim();
    if (value && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)) {
      push('error', 'Invalid project name', 'Use letters, numbers, dashes or underscores.');
      return;
    }
    if (await patchConversation({ project: value || null })) {
      push('success', value ? 'Project folder set' : 'Project folder cleared');
    }
  };

  const removeConversation = async () => {
    if (!detail) return;
    if (!window.confirm(`Delete “${detail.title}”? This cannot be undone.`)) return;
    try {
      await api(`/conversations/${detail.id}`, { method: 'DELETE' });
      push('success', 'Conversation deleted');
      setSearchParams({});
      setDetail(null);
      await refreshList();
    } catch (caught) {
      setError(caught);
    }
  };

  const attachStream = (conversationId: string, path: string, body: Record<string, unknown>, tempUserId?: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamText('');
    setStreamReasoning('');
    setBusy(true);
    const placeholderId = `stream-${Date.now()}`;
    setDetail((current) =>
      current
        ? {
            ...current,
            messages: [
              ...current.messages,
              {
                id: placeholderId,
                conversationId,
                role: 'assistant',
                content: '',
                reasoning: null,
                model: current.model?.modelId ?? null,
                modelName: current.model?.displayName ?? null,
                provider: current.model?.providerName ?? null,
                providerKind: current.model?.providerKind ?? null,
                usage: null,
                usageEstimated: false,
                costUsd: null,
                latencyMs: null,
                error: null,
                createdAt: new Date().toISOString(),
              },
            ],
          }
        : current,
    );

    void streamSse(`/conversations/${conversationId}${path}`, { method: 'POST', body, signal: controller.signal }, {
      onEvent: (event, raw) => {
        const data = (raw ?? {}) as Record<string, unknown>;
        if (event === 'user' && tempUserId) {
          const message = data.message as MessageView | undefined;
          if (message) {
            setDetail((current) =>
              current
                ? { ...current, messages: current.messages.map((m) => (m.id === tempUserId ? message : m)) }
                : current,
            );
          }
        } else if (event === 'delta') {
          setStreamText((current) => current + String(data.text ?? ''));
        } else if (event === 'reasoning') {
          setStreamReasoning((current) => current + String(data.text ?? ''));
        } else if (event === 'usage') {
          const usage = data.usage as MessageView['usage'];
          const costUsd = Number(data.costUsd ?? 0);
          const latencyMs = Number(data.latencyMs ?? 0);
          setDetail((current) =>
            current
              ? {
                  ...current,
                  messages: current.messages.map((m) =>
                    m.id === placeholderId ? { ...m, usage, costUsd, latencyMs } : m,
                  ),
                }
              : current,
          );
        } else if (event === 'done') {
          const message = data.message as MessageView | undefined;
          if (message) {
            setDetail((current) =>
              current
                ? {
                    ...current,
                    messages: current.messages.map((m) =>
                      m.id === placeholderId || m.id === message.id ? message : m,
                    ),
                  }
                : current,
            );
          }
        } else if (event === 'error') {
          push('error', 'Generation failed', String(data.message ?? 'Unknown error'));
        }
      },
      onError: (caught) => {
        push('error', 'Stream interrupted', caught.message);
      },
    })
      .catch(() => undefined)
      .finally(async () => {
        setStreaming(false);
        setBusy(false);
        abortRef.current = null;
        setStreamText('');
        setStreamReasoning('');
        if (conversationId) {
          await loadConversation(conversationId);
          await refreshList();
        }
      });
  };

  const send = () => {
    if (!detail || !composer.trim() || busy) return;
    const content = composer.trim();
    setComposer('');
    const tempUserId = `user-${Date.now()}`;
    const optimistic: MessageView = {
      id: tempUserId,
      conversationId: detail.id,
      role: 'user',
      content,
      reasoning: null,
      model: null,
      modelName: null,
      provider: null,
      providerKind: null,
      usage: null,
      usageEstimated: false,
      costUsd: null,
      latencyMs: null,
      error: null,
      createdAt: new Date().toISOString(),
    };
    setDetail((current) =>
      current ? { ...current, messages: [...current.messages, optimistic] } : current,
    );
    const body: Record<string, unknown> = { content };
    if (detail.modelRecordId) body.modelRecordId = detail.modelRecordId;
    if (Object.keys(detail.params).length) body.params = detail.params;
    attachStream(detail.id, '/messages/stream', body, tempUserId);
  };

  const regenerate = () => {
    if (!detail || busy) return;
    const lastUser = [...detail.messages].reverse().find((message) => message.role === 'user');
    if (!lastUser) return;
    setDetail((current) =>
      current
        ? {
            ...current,
            messages: current.messages.filter(
              (message, index) => index !== current.messages.length - 1 || message.role !== 'assistant',
            ),
          }
        : current,
    );
    attachStream(detail.id, '/regenerate/stream', {
      modelRecordId: detail.modelRecordId,
      params: detail.params,
    });
  };

  const stop = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setBusy(false);
  };

  const onComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  if (!serverConnected) {
    return (
      <>
        <header className="page-head page-head-compact">
          <div>
            <div className="eyebrow">Workspace · Chat</div>
            <h1>Chat</h1>
            <p>Chat with real models once a server is connected.</p>
          </div>
        </header>
        <ServerRequired
          page="Multi-chat"
          description="Conversations, streaming and provider calls run on a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => (selectedId ? loadConversation(selectedId) : refreshList())} />
        </div>
      )}

      <div className={`chat-studio ${detail ? 'has-detail' : 'no-detail'} ${denseMode ? 'with-inspector' : ''}`}>
        <aside className="chat-list">
          <div className="chat-list-head">
            <div>
              <span className="section-kicker">Threads</span>
              <strong>
                {conversations.length} {conversations.length === 1 ? 'conversation' : 'conversations'}
              </strong>
            </div>
            <button
              className="icon-btn"
              title={showArchived ? 'Show active conversations' : 'Show archived conversations'}
              aria-label={showArchived ? 'Show active conversations' : 'Show archived conversations'}
              onClick={() => {
                setShowArchived((value) => !value);
                setSearchParams({});
                setDetail(null);
              }}
            >
              {showArchived ? <MessagesSquare /> : <Archive />}
            </button>
          </div>
          <div className="chat-list-tools">
            <button className="btn btn-primary btn-sm new-thread-btn" onClick={() => setNewOpen(true)}>
              <MessageSquarePlus size={14} /> New conversation
            </button>
            <label className="chat-search">
              <Search size={13} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search threads"
                aria-label="Search conversations"
              />
            </label>
          </div>
          {!promoDismissed && (
            <div className="chat-promo">
              <strong>Get more done with agents</strong>
              <p>
                Bind a project folder, then let the workspace panel, IDE and terminal work on
                the same files.
              </p>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-sm btn-primary" onClick={() => setNewOpen(true)}>
                  Try it now
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    localStorage.setItem(PROMO_DISMISSED_KEY, '1');
                    setPromoDismissed(true);
                  }}
                >
                  Hide this
                </button>
              </div>
            </div>
          )}
          <div className="chat-list-body">
            {loadingList ? (
              <div className="col" style={{ padding: 8 }}>
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="skeleton" style={{ height: 46 }} />
                ))}
              </div>
            ) : filtered.length ? (
              <>
                {recent.length > 0 && <div className="chat-list-label">Recent</div>}
                {recent.map(renderConversation)}
                {older.length > 0 && <div className="chat-list-label">Older</div>}
                {older.map(renderConversation)}
              </>
            ) : (
              <EmptyState
                icon={<MessagesSquare />}
                title={showArchived ? 'No archived threads' : 'No conversations yet'}
                description={
                  showArchived
                    ? 'Archived threads stay available here.'
                    : 'Start a thread and pick the model that should answer.'
                }
                action={
                  showArchived ? undefined : (
                    <button className="btn btn-sm" onClick={() => setNewOpen(true)}>
                      New conversation
                    </button>
                  )
                }
              />
            )}
          </div>
          <div className="chat-list-foot">
            <span>{showArchived ? 'Archived' : 'Active'}</span>
            <Link to="/providers">Providers &amp; models</Link>
          </div>
        </aside>

        <section className="chat-main">
          {detail ? (
            <>
              <header className="chat-head">
                <div className="chat-head-title">
                  <button
                    className="icon-btn chat-back mobile-only"
                    onClick={() => setSearchParams({})}
                    aria-label="Back to threads"
                  >
                    <ArrowLeft />
                  </button>
                  {detail.model && (
                    <ProviderLogo
                      kind={detail.model.providerKind}
                      modelId={detail.model.modelId}
                      displayName={detail.model.displayName}
                      size={30}
                    />
                  )}
                  <div className="chat-title-copy">
                    <div className="row" style={{ gap: 7, minWidth: 0 }}>
                      <h1>{detail.title}</h1>
                      {detail.pinned && <Pin size={12} style={{ color: 'var(--accent)' }} />}
                      {detail.project && <Badge tone="neutral">{detail.project}</Badge>}
                    </div>
                    <p>
                      {detail.model ? `${detail.model.providerName} · ${detail.model.displayName}` : 'No model selected'}
                      <span> / </span>
                      {detail.messageCount} messages
                    </p>
                  </div>
                </div>
                <div className="chat-head-actions">
                  <button
                    className="icon-btn"
                    title={denseMode ? 'Hide inspector and workspace' : 'Show inspector and workspace'}
                    aria-label={denseMode ? 'Hide inspector' : 'Show inspector'}
                    onClick={() => setDenseMode((value) => !value)}
                  >
                    <SlidersHorizontal />
                  </button>
                  <button
                    className="icon-btn"
                    title={detail.pinned ? 'Unpin' : 'Pin'}
                    onClick={() => void patchConversation({ pinned: !detail.pinned })}
                  >
                    <Pin />
                  </button>
                  <button
                    className="icon-btn"
                    title="Rename"
                    onClick={() => {
                      setRenameValue(detail.title);
                      setRenameOpen(true);
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    className="icon-btn"
                    title={showArchived ? 'Restore' : 'Archive'}
                    onClick={() => void patchConversation({ archived: !showArchived })}
                  >
                    {showArchived ? <ArchiveRestore /> : <Archive />}
                  </button>
                  <button className="icon-btn danger-icon" title="Delete" onClick={() => void removeConversation()}>
                    <Trash2 />
                  </button>
                </div>
              </header>

              <div className="chat-scroll" ref={scrollRef}>
                {detail.messages.length === 0 && !streaming && (
                  <div className="chat-empty-thread">
                    <span className="section-kicker">Ready</span>
                    <h2>Ask {detail.model?.displayName ?? 'the model'} anything.</h2>
                    <p>This thread keeps its own model, prompt and history. Try a task, paste a document, or start with a prompt.</p>
                    <div className="chat-starters">
                      <button onClick={() => setComposer('Summarize the key points of this topic: ')}>Summarize a topic</button>
                      <button onClick={() => setComposer('Review this code and list the risks: ')}>Review code</button>
                      <button onClick={() => setComposer('Draft a plan for: ')}>Draft a plan</button>
                    </div>
                  </div>
                )}
                {detail.messages.map((message) => {
                  const isPlaceholder = message.id.startsWith('stream-');
                  const content = isPlaceholder && streaming ? streamText : message.content;
                  const reasoningText =
                    (isPlaceholder && streaming ? streamReasoning : message.reasoning) ?? '';
                  if (isPlaceholder && !streaming && !content) return null;
                  return (
                    <div className={`msg ${message.role}`} key={message.id}>
                      {message.role === 'user' ? (
                        <div className="msg-avatar">
                          <User size={14} />
                        </div>
                      ) : (
                        <ProviderLogo
                          className="msg-avatar"
                          kind={message.providerKind ?? detail.model?.providerKind}
                          modelId={message.model ?? detail.model?.modelId}
                          displayName={message.modelName ?? detail.model?.displayName}
                          size={28}
                          title={message.provider ?? detail.model?.providerName ?? 'Assistant'}
                        />
                      )}
                      <div className="msg-body">
                        <div className="msg-meta">
                          <strong>
                            {message.role === 'user'
                              ? user?.name ?? 'You'
                              : message.modelName ?? message.model ?? detail.model?.displayName ?? 'Assistant'}
                          </strong>
                          {message.provider && <span>· {message.provider}</span>}
                          {message.latencyMs !== null && <span>· {formatMs(message.latencyMs)}</span>}
                          {message.usage && (
                            <span>· {formatNumber(message.usage.totalTokens)} tokens</span>
                          )}
                          {message.costUsd !== null && message.costUsd !== undefined && (
                            <span>· {formatCost(message.costUsd)}</span>
                          )}
                          {message.usageEstimated && <Badge tone="warn">estimated</Badge>}
                        </div>
                        <div className="msg-content">
                          {message.role === 'assistant' ? (
                            <>
                              <ReasoningBlock text={reasoningText} streaming={isPlaceholder && streaming} />
                              {content ? (
                                <>
                                  <Markdown content={content} />
                                  {isPlaceholder && streaming && <span className="cursor-blink" />}
                                </>
                              ) : (
                                <Spinner label="Waiting for first token" />
                              )}
                            </>
                          ) : (
                            <span style={{ whiteSpace: 'pre-wrap' }}>{content}</span>
                          )}
                        </div>
                        {message.error && (
                          <div className="ws-msg-error">
                            <TriangleAlert size={14} style={{ flex: 'none', marginTop: 1 }} />
                            <span className="grow">{message.error}</span>
                            {message.role === 'assistant' && !streaming && (
                              <button className="btn btn-sm" onClick={regenerate}>
                                <RefreshCw size={12} /> Retry
                              </button>
                            )}
                          </div>
                        )}
                        {content && !isPlaceholder && (
                          <div className="msg-actions">
                            <CopyButton text={content} label="Copy" />
                            {message.role === 'assistant' && !streaming && (
                              <button className="icon-btn" title="Regenerate response" onClick={regenerate}>
                                <RefreshCw />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {streaming && !detail.messages.some((message) => message.id.startsWith('stream-')) && (
                  <div className="msg assistant">
                    <ProviderLogo
                      className="msg-avatar"
                      kind={detail.model?.providerKind}
                      modelId={detail.model?.modelId}
                      displayName={detail.model?.displayName}
                      size={28}
                      title={detail.model?.providerName ?? 'Assistant'}
                    />
                    <div className="msg-body">
                      <div className="msg-content">
                        <ReasoningBlock text={streamReasoning} streaming />
                        {streamText ? <Markdown content={streamText} /> : <Spinner label="Thinking" />}
                        <span className="cursor-blink" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="chat-composer">
                <div className="composer-box">
                  <textarea
                    ref={composerRef}
                    value={composer}
                    onChange={(event) => setComposer(event.target.value)}
                    onKeyDown={onComposerKey}
                    placeholder={
                      enabledModels.length
                        ? `Message ${detail.model?.displayName ?? 'model'}…`
                        : 'Add a provider and model first'
                    }
                    disabled={!detail.modelRecordId || streaming}
                    rows={1}
                  />
                  <div className="composer-foot">
                    <div className="composer-model">
                      {detail.model && (
                        <ProviderLogo
                          kind={detail.model.providerKind}
                          modelId={detail.model.modelId}
                          displayName={detail.model.displayName}
                          size={18}
                        />
                      )}
                      <select
                        className="select"
                        value={detail.modelRecordId ?? ''}
                        onChange={(event) => void patchConversation({ modelRecordId: event.target.value })}
                        aria-label="Conversation model"
                      >
                        {!detail.modelRecordId && <option value="">Select model</option>}
                        {enabledModels.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.providerName} / {model.displayName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="composer-actions">
                      {detail.messages.some((message) => message.role === 'assistant') && !streaming && (
                        <button className="icon-btn" title="Regenerate last response" onClick={regenerate}>
                          <RefreshCw />
                        </button>
                      )}
                      {streaming ? (
                        <button className="btn btn-sm btn-danger" onClick={stop}>
                          <Square size={12} /> Stop
                        </button>
                      ) : (
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={!composer.trim() || busy || !detail.modelRecordId}
                          onClick={send}
                        >
                          <Send size={13} /> Send
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="composer-note">
                  <span>
                    {detail.model
                      ? `${detail.model.providerName} · ${formatNumber(detail.model.contextWindow)} context`
                      : 'No model selected'}
                  </span>
                  <span className="mono">Enter to send · Shift+Enter for newline</span>
                </div>
              </div>
            </>
          ) : loadingDetail ? (
            <div style={{ padding: 24 }}>
              <Spinner label="Loading conversation" />
            </div>
          ) : (
            <div className="chat-welcome">
              <span className="section-kicker">New thread</span>
              <h1>Start a conversation.</h1>
              <p>
                Each thread keeps its own model, system prompt and history. Pick a model and ask
                a question, or hand over a task.
              </p>
              <button className="btn btn-primary" onClick={() => setNewOpen(true)}>
                <MessageSquarePlus size={14} /> New conversation
              </button>
              <div className="chat-welcome-grid">
                <div>
                  <strong>Independent context</strong>
                  <span>Switch models without losing the thread.</span>
                </div>
                <div>
                  <strong>Project folder</strong>
                  <span>Give agents a workspace when you need one.</span>
                </div>
                <div>
                  <strong>Measured usage</strong>
                  <span>Tokens, cost and latency stay visible.</span>
                </div>
              </div>
            </div>
          )}
        </section>

        {denseMode && (
        <aside className="chat-side">
          <div className="chat-side-head">
            <span className="small" style={{ fontWeight: 650 }}>
              Inspector
            </span>
            <Badge tone="violet">thread</Badge>
          </div>
          <div className="chat-side-body">
            {detail ? (
              <>
                <div className="side-section">
                  <h4>Project folder</h4>
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      className="input"
                      value={projectDraft}
                      onChange={(event) => setProjectDraft(event.target.value)}
                      placeholder="my-project"
                      aria-label="Project folder name"
                    />
                    <button className="btn btn-sm" onClick={() => void saveProject()}>
                      <FolderCog size={13} /> Set
                    </button>
                  </div>
                  <p className="tiny dim" style={{ marginTop: 6 }}>
                    Files live in <code>projects/{projectDraft.trim() || '<name>'}</code> on the
                    server workspace. Agents receive the folder in their context.
                  </p>
                </div>

                <div className="side-section">
                  <h4>Workspace</h4>
                  <WorkspacePanel
                    project={detail.project ?? null}
                    onInsertPath={(path) =>
                      setComposer((current) => (current ? `${current} ${path}` : path))
                    }
                  />
                </div>

                <div className="side-section">
                  <h4>Terminal</h4>
                  <ChatTerminal project={detail.project ?? null} />
                </div>

                <div className="side-section">
                  <h4>Model</h4>
                  <div className="card card-pad" style={{ background: 'var(--bg-soft)' }}>
                    <div className="row" style={{ gap: 8 }}>
                      <ProviderLogo
                        kind={detail.model?.providerKind}
                        modelId={detail.model?.modelId}
                        displayName={detail.model?.displayName}
                        size={28}
                      />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="small truncate" style={{ fontWeight: 620 }}>
                          {detail.model?.displayName ?? 'Not selected'}
                        </div>
                        <div className="tiny dim truncate">
                          {detail.model ? `${detail.model.providerName} · ${detail.model.providerKind}` : '—'}
                        </div>
                      </div>
                    </div>
                    {detail.model && (
                      <div className="chip-list mt-8">
                        {detail.model.capabilities.map((capability) => (
                          <Badge key={capability} tone="blue">
                            {capability}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="side-section">
                  <h4>Sampling</h4>
                  <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <div className="field">
                      <label>Temperature</label>
                      <input
                        className="input"
                        type="number"
                        step="0.1"
                        min="0"
                        max="2"
                        value={paramsDraft.temperature}
                        onChange={(event) =>
                          setParamsDraft((draft) => ({ ...draft, temperature: event.target.value }))
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Top P</label>
                      <input
                        className="input"
                        type="number"
                        step="0.05"
                        min="0"
                        max="1"
                        value={paramsDraft.topP}
                        onChange={(event) => setParamsDraft((draft) => ({ ...draft, topP: event.target.value }))}
                      />
                    </div>
                    <div className="field" style={{ gridColumn: '1 / -1' }}>
                      <label>Max output tokens</label>
                      <input
                        className="input"
                        type="number"
                        min="1"
                        placeholder="Model default"
                        value={paramsDraft.maxTokens}
                        onChange={(event) =>
                          setParamsDraft((draft) => ({ ...draft, maxTokens: event.target.value }))
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="side-section">
                  <h4>System prompt</h4>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 110, fontSize: 12 }}
                    value={systemDraft}
                    onChange={(event) => setSystemDraft(event.target.value)}
                    placeholder="Optional behavior for this thread"
                  />
                  <button className="btn btn-sm" onClick={() => void saveParams()} disabled={paramsSaving}>
                    {paramsSaving ? <span className="spinner" /> : null} Save settings
                  </button>
                </div>

                <div className="side-section">
                  <h4>Thread usage</h4>
                  <div className="kv">
                    <span>Messages</span>
                    <span>{detail.messages.length}</span>
                  </div>
                  <div className="kv">
                    <span>Tokens</span>
                    <span>{formatNumber(totals.tokens)}</span>
                  </div>
                  <div className="kv">
                    <span>Cost</span>
                    <span>{formatCost(totals.cost)}</span>
                  </div>
                  <div className="kv">
                    <span>Created</span>
                    <span>{timeAgo(detail.createdAt)}</span>
                  </div>
                  <div className="kv">
                    <span>Status</span>
                    <span>
                      <StatusBadge
                        status={
                          streaming
                            ? 'running'
                            : detail.messages.some((message) => message.error)
                              ? 'failed'
                              : detail.messages.length
                                ? 'succeeded'
                                : 'idle'
                        }
                      />
                    </span>
                  </div>
                </div>

                <div className="side-section">
                  <h4>Quick actions</h4>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      void downloadFile(
                        `/conversations/${detail.id}/export`,
                        `${detail.title.replace(/\s+/g, '-').toLowerCase()}.json`,
                      ).catch((caught) => push('error', 'Export failed', String(caught)))
                    }
                  >
                    Export JSON
                  </button>
                  <Link className="btn btn-sm" to="/compare">
                    Compare this model
                  </Link>
                </div>
              </>
            ) : (
              <div className="muted small">Select a conversation to inspect model, sampling and usage.</div>
            )}
          </div>
        </aside>
        )}
      </div>

      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="New conversation"
        footer={
          <>
            <button className="btn" onClick={() => setNewOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={(event) => void createConversation(event)} disabled={busy}>
              {busy ? <span className="spinner" /> : 'Create thread'}
            </button>
          </>
        }
      >
        {providers.length === 0 && (
          <div className="card card-pad" style={{ background: 'rgba(251,191,36,0.06)', marginBottom: 14 }}>
            <div className="small" style={{ fontWeight: 620 }}>
              No providers configured
            </div>
            <p className="tiny muted">
              Add a provider and at least one model to make conversations useful.{' '}
              <Link to="/providers">Open providers →</Link>
            </p>
          </div>
        )}
        <div className="form-grid">
          <Field label="Title" hint="optional" full>
            <input
              className="input"
              value={form.title}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="Auto-named from the first message"
              maxLength={200}
            />
          </Field>
          <Field label="Model" full>
            <select
              className="select"
              value={form.modelRecordId}
              onChange={(event) => setForm((current) => ({ ...current, modelRecordId: event.target.value }))}
            >
              <option value="">Use workspace default</option>
              {enabledModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.providerName} / {model.displayName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Temperature" hint="0 – 2">
            <input
              className="input"
              type="number"
              min="0"
              max="2"
              step="0.1"
              value={form.temperature}
              onChange={(event) => setForm((current) => ({ ...current, temperature: event.target.value }))}
            />
          </Field>
          <Field label="Project folder" hint="optional">
            <input
              className="input"
              value={form.project}
              onChange={(event) => setForm((current) => ({ ...current, project: event.target.value }))}
              placeholder="my-project"
              maxLength={60}
            />
          </Field>
          <Field label="System prompt" hint="optional" full>
            <textarea
              className="textarea"
              value={form.systemPrompt}
              onChange={(event) => setForm((current) => ({ ...current, systemPrompt: event.target.value }))}
              placeholder="Persona, constraints, output format…"
              maxLength={50_000}
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="Rename conversation"
        footer={
          <>
            <button className="btn" onClick={() => setRenameOpen(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                void patchConversation({ title: renameValue.trim() || 'Untitled conversation' });
                setRenameOpen(false);
              }}
            >
              Save title
            </button>
          </>
        }
      >
        <Field label="Title">
          <input className="input" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} />
        </Field>
      </Modal>
    </>
  );
}
