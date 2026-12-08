import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  Bot,
  Copy,
  MessageSquarePlus,
  MessagesSquare,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  Send,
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
import { Badge, CopyButton, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner, StatusBadge } from '../components/ui';
import { Markdown } from '../components/Markdown';
import { ProviderLogo } from '../components/ProviderLogo';
import { formatCost, formatMs, formatNumber, initials, timeAgo } from '../lib/format';

interface NewConversationForm {
  title: string;
  modelRecordId: string;
  systemPrompt: string;
  temperature: string;
}

const DEFAULT_FORM: NewConversationForm = {
  title: '',
  modelRecordId: '',
  systemPrompt: '',
  temperature: '0.7',
};

export function MultiChat() {
  const { models, providers, refreshModels } = usePlatform();
  const { push } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('c');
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
  const [busy, setBusy] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState<NewConversationForm>(DEFAULT_FORM);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [paramsDraft, setParamsDraft] = useState({ temperature: '0.7', topP: '1', maxTokens: '' });
  const [systemDraft, setSystemDraft] = useState('');
  const [paramsSaving, setParamsSaving] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const enabledModels = useMemo(() => models.filter((model) => model.enabled), [models]);

  const refreshList = useCallback(async () => {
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
  }, [showArchived]);

  const loadConversation = useCallback(async (id: string) => {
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
      setStreamText('');
    } catch (caught) {
      setError(caught);
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    if (selectedId) void loadConversation(selectedId);
    else setDetail(null);
  }, [selectedId, loadConversation]);

  useEffect(() => {
    if (!selectedId && !loadingList && conversations[0]) {
      setSearchParams({ c: conversations[0].id }, { replace: true });
    }
  }, [conversations, loadingList, selectedId, setSearchParams]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [detail?.messages.length, streamText]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter(
      (conversation) =>
        conversation.title.toLowerCase().includes(query) ||
        (conversation.model?.displayName ?? '').toLowerCase().includes(query),
    );
  }, [conversations, search]);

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

  const patchConversation = async (patch: Record<string, unknown>) => {
    if (!detail) return;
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
    } catch (caught) {
      setError(caught);
    }
  };

  const saveParams = async () => {
    if (!detail) return;
    setParamsSaving(true);
    try {
      await patchConversation({
        params: {
          temperature: Number(paramsDraft.temperature),
          topP: Number(paramsDraft.topP),
          maxTokens: paramsDraft.maxTokens ? Number(paramsDraft.maxTokens) : undefined,
        },
        systemPrompt: systemDraft,
        modelRecordId: detail.modelRecordId ?? undefined,
      });
      push('success', 'Conversation settings saved');
    } finally {
      setParamsSaving(false);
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

  return (
    <>
      <PageHead
        eyebrow="2.1 · Multi-chat"
        title="Independent model conversations"
        description="Each thread keeps its own model, system prompt, parameters and history. Switch models per conversation without losing context."
        actions={
          <button className="btn btn-primary" onClick={() => setNewOpen(true)}>
            <MessageSquarePlus /> New conversation
          </button>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => (selectedId ? loadConversation(selectedId) : refreshList())} />
        </div>
      )}

      <div className="chat-layout">
        <aside className="chat-list">
          <div className="chat-list-head">
            <div className="row" style={{ gap: 7 }}>
              <MessagesSquare size={14} style={{ color: 'var(--accent)' }} />
              <span className="small" style={{ fontWeight: 650 }}>
                Threads
              </span>
            </div>
            <div className="row" style={{ gap: 5 }}>
              <Badge>{conversations.length}</Badge>
              <button
                className="icon-btn"
                title={showArchived ? 'Show active conversations' : 'Show archived conversations'}
                onClick={() => {
                  setShowArchived((value) => !value);
                  setSearchParams({});
                  setDetail(null);
                }}
              >
                {showArchived ? <MessagesSquare /> : <Archive />}
              </button>
            </div>
          </div>
          <div style={{ padding: '8px 10px 4px' }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                style={{ position: 'absolute', left: 9, top: 10, color: 'var(--dim)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 28, height: 32, fontSize: 12 }}
                placeholder="Search conversations"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div className="chat-list-body">
            {loadingList ? (
              <div className="col" style={{ padding: 8 }}>
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="skeleton" style={{ height: 42 }} />
                ))}
              </div>
            ) : filtered.length ? (
              filtered.map((conversation) => (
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
              ))
            ) : (
              <EmptyState
                icon={<MessagesSquare />}
                title={showArchived ? 'No archived conversations' : 'No conversations'}
                description={showArchived ? 'Archived threads stay available here.' : 'Create a thread and pick a model to begin.'}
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
        </aside>

        <section className="chat-main">
          {detail ? (
            <>
              <div className="chat-main-head">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 7 }}>
                    {detail.model && (
                      <ProviderLogo
                        kind={detail.model.providerKind}
                        modelId={detail.model.modelId}
                        displayName={detail.model.displayName}
                        size={18}
                      />
                    )}
                    <span className="small truncate" style={{ fontWeight: 660 }}>
                      {detail.title}
                    </span>
                    {detail.pinned && <Pin size={11} style={{ color: 'var(--accent)' }} />}
                  </div>
                  <div className="tiny dim truncate">
                    {detail.model ? `${detail.model.providerName} · ${detail.model.displayName}` : 'No model selected'} ·{' '}
                    {detail.messageCount} messages
                  </div>
                </div>
                <div className="row" style={{ gap: 3 }}>
                  <span className="ws-model-pill" title={detail.model ? `${detail.model.providerName} · ${detail.model.displayName}` : 'No model selected'}>
                    {detail.model && (
                      <ProviderLogo
                        kind={detail.model.providerKind}
                        modelId={detail.model.modelId}
                        displayName={detail.model.displayName}
                        size={16}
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
                  </span>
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
                  <button className="icon-btn" title="Delete" onClick={() => void removeConversation()}>
                    <Trash2 />
                  </button>
                </div>
              </div>

              <div className="chat-scroll" ref={scrollRef}>
                {detail.messages.length === 0 && !streaming && (
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <EmptyState
                      icon={<Bot size={34} />}
                      title="Start the conversation"
                      description={`This thread is bound to ${detail.model?.displayName ?? 'no model yet'}. Ask a question, paste a document, or give it a task.`}
                    />
                  </div>
                )}
                {detail.messages.map((message) => {
                  const isPlaceholder = message.id.startsWith('stream-');
                  const content = isPlaceholder && streaming ? streamText : message.content;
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
                            content ? (
                              <>
                                <Markdown content={content} />
                                {isPlaceholder && streaming && <span className="cursor-blink" />}
                              </>
                            ) : (
                              <Spinner label="Waiting for first token" />
                            )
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
                        {streamText ? <Markdown content={streamText} /> : <Spinner label="Thinking" />}
                        <span className="cursor-blink" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="chat-composer">
                <div className="composer-box">
                  {/* 0.6.0: Compare and Collaborate are modes of this
                      composer, not top-level tabs — a picker, so the chat
                      stays the one clear action here. */}
                  <div className="ws-mode-picker">
                    <label className="tiny dim" htmlFor="chat-mode">
                      Mode
                    </label>
                    <select
                      id="chat-mode"
                      className="select"
                      value="chat"
                      onChange={(event) => {
                        if (event.target.value === 'compare') navigate('/compare');
                        else if (event.target.value === 'orchestrate') navigate('/orchestrate');
                      }}
                      aria-label="Workspace mode"
                    >
                      <option value="chat">Chat — one model, one thread</option>
                      <option value="compare">Compare — one prompt, many models</option>
                      <option value="orchestrate">Collaborate — a team of agents</option>
                    </select>
                  </div>
                  <textarea
                    ref={composerRef}
                    value={composer}
                    onChange={(event) => setComposer(event.target.value)}
                    onKeyDown={onComposerKey}
                    placeholder={
                      enabledModels.length
                        ? `Message ${detail.model?.displayName ?? 'model'} — Enter to send, Shift+Enter for newline`
                        : 'Add a provider and model first'
                    }
                    disabled={!detail.modelRecordId || streaming}
                    rows={1}
                  />
                  <div className="composer-foot">
                    <div className="row" style={{ gap: 6 }}>
                      <span className="tiny dim">
                        {detail.model ? `${detail.model.providerName} · ${detail.model.displayName}` : 'No model'}
                      </span>
                      {detail.model && detail.model.capabilities.includes('streaming') && (
                        <Badge tone="accent">streaming</Badge>
                      )}
                    </div>
                    <div className="row" style={{ gap: 5 }}>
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
                  {detail.model && (
                    <div className="ws-cap-chips" aria-label="Model capabilities">
                      {detail.model.capabilities.map((capability) => (
                        <Badge key={capability} tone="blue">
                          {capability}
                        </Badge>
                      ))}
                      {detail.model.contextWindow > 0 && (
                        <Badge tone="neutral">{formatNumber(detail.model.contextWindow)} context</Badge>
                      )}
                      {detail.model.maxOutputTokens > 0 && (
                        <Badge tone="neutral">{formatNumber(detail.model.maxOutputTokens)} max out</Badge>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : loadingDetail ? (
            <div style={{ padding: 24 }}>
              <Spinner label="Loading conversation" />
            </div>
          ) : (
            <EmptyState
              icon={<MessagesSquare />}
              title="Select or create a conversation"
              description="Independent threads let you keep separate contexts for different models, projects and tasks."
              action={
                <button className="btn" onClick={() => setNewOpen(true)}>
                  <MessageSquarePlus /> New conversation
                </button>
              }
            />
          )}
        </section>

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
