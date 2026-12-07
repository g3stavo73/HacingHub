import type { Database } from './database.js';

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  );

  CREATE TABLE api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX idx_api_keys_user ON api_keys(user_id);

  CREATE TABLE settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE providers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    base_url TEXT,
    credential TEXT,
    organization TEXT,
    headers TEXT NOT NULL DEFAULT '{}',
    config TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_providers_user ON providers(user_id);

  CREATE TABLE models (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    model_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    context_window INTEGER NOT NULL DEFAULT 0,
    max_output_tokens INTEGER NOT NULL DEFAULT 0,
    input_price_per_mtok REAL NOT NULL DEFAULT 0,
    output_price_per_mtok REAL NOT NULL DEFAULT 0,
    capabilities TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    UNIQUE(user_id, provider_id, model_id)
  );
  CREATE INDEX idx_models_user ON models(user_id);
  CREATE INDEX idx_models_provider ON models(provider_id);

  CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    model_record_id TEXT REFERENCES models(id) ON DELETE SET NULL,
    system_prompt TEXT NOT NULL DEFAULT '',
    params TEXT NOT NULL DEFAULT '{}',
    pinned INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_conversations_user ON conversations(user_id, archived, updated_at);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    model TEXT,
    provider TEXT,
    usage TEXT,
    usage_estimated INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    latency_ms INTEGER,
    error TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_messages_conversation ON messages(conversation_id, created_at);

  CREATE TABLE comparisons (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    prompt TEXT NOT NULL,
    system_prompt TEXT NOT NULL DEFAULT '',
    params TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX idx_comparisons_user ON comparisons(user_id, created_at);

  CREATE TABLE comparison_responses (
    id TEXT PRIMARY KEY,
    comparison_id TEXT NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
    model_record_id TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    model_name TEXT NOT NULL,
    provider_kind TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    content TEXT NOT NULL DEFAULT '',
    usage TEXT,
    usage_estimated INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER,
    ttft_ms INTEGER,
    cost_usd REAL,
    finish_reason TEXT,
    error TEXT,
    rating INTEGER,
    evaluation TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_comparison_responses ON comparison_responses(comparison_id);

  CREATE TABLE orchestration_runs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    objective TEXT NOT NULL,
    strategy TEXT NOT NULL,
    review_agent_key TEXT,
    status TEXT NOT NULL DEFAULT 'queued',
    agents TEXT NOT NULL,
    limits TEXT NOT NULL,
    result TEXT,
    error TEXT,
    usage TEXT,
    cost_usd REAL NOT NULL DEFAULT 0,
    started_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_orchestration_runs_user ON orchestration_runs(user_id, created_at);

  CREATE TABLE orchestration_tasks (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES orchestration_runs(id) ON DELETE CASCADE,
    agent_key TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    title TEXT NOT NULL,
    instruction TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    output TEXT,
    error TEXT,
    usage TEXT,
    depends_on TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL DEFAULT 0,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX idx_orchestration_tasks_run ON orchestration_tasks(run_id, position);

  CREATE TABLE orchestration_messages (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES orchestration_runs(id) ON DELETE CASCADE,
    from_agent TEXT NOT NULL,
    to_agent TEXT,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_orchestration_messages_run ON orchestration_messages(run_id, created_at);

  CREATE TABLE orchestration_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES orchestration_runs(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_orchestration_events_run ON orchestration_events(run_id, seq);

  CREATE TABLE agent_systems (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    config TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_agent_systems_user ON agent_systems(user_id, updated_at);

  CREATE TABLE agent_system_runs (
    id TEXT PRIMARY KEY,
    system_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    system_name TEXT NOT NULL,
    objective TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    config TEXT NOT NULL,
    result TEXT,
    error TEXT,
    usage TEXT,
    cost_usd REAL NOT NULL DEFAULT 0,
    started_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_agent_system_runs_user ON agent_system_runs(user_id, created_at);
  CREATE INDEX idx_agent_system_runs_system ON agent_system_runs(system_id, created_at);

  CREATE TABLE agent_steps (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES agent_system_runs(id) ON DELETE CASCADE,
    agent_key TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    hop INTEGER NOT NULL,
    status TEXT NOT NULL,
    input TEXT NOT NULL DEFAULT '',
    output TEXT,
    usage TEXT,
    tool_calls TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL DEFAULT 0,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX idx_agent_steps_run ON agent_steps(run_id, position);

  CREATE TABLE agent_run_messages (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES agent_system_runs(id) ON DELETE CASCADE,
    from_agent TEXT NOT NULL,
    to_agent TEXT,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_agent_run_messages_run ON agent_run_messages(run_id, created_at);

  CREATE TABLE tool_invocations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    run_id TEXT,
    agent_key TEXT,
    tool TEXT NOT NULL,
    args TEXT NOT NULL,
    status TEXT NOT NULL,
    result TEXT,
    error TEXT,
    duration_ms INTEGER,
    decision TEXT,
    approval_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_tool_invocations_user ON tool_invocations(user_id, created_at);
  CREATE INDEX idx_tool_invocations_run ON tool_invocations(run_id);

  CREATE TABLE approvals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    run_id TEXT,
    agent_key TEXT,
    tool TEXT NOT NULL,
    args_hash TEXT NOT NULL,
    args_preview TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    reason TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX idx_approvals_user ON approvals(user_id, status, created_at);

  CREATE TABLE usage_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider_id TEXT,
    model_record_id TEXT,
    provider_name TEXT,
    model_name TEXT,
    source TEXT NOT NULL,
    source_id TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    latency_ms INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_usage_user ON usage_records(user_id, created_at);
  CREATE INDEX idx_usage_source ON usage_records(user_id, source, created_at);

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    action TEXT NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    metadata TEXT,
    ip TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_audit_user ON audit_log(user_id, created_at);
  `,
  `ALTER TABLE approvals ADD COLUMN args TEXT;`,
  `
  UPDATE conversations
     SET title = rtrim(substr(title, 1, instr(title, char(10) || '…[truncated') - 1))
   WHERE instr(title, char(10) || '…[truncated') > 0;
  UPDATE comparisons
     SET title = rtrim(substr(title, 1, instr(title, char(10) || '…[truncated') - 1))
   WHERE instr(title, char(10) || '…[truncated') > 0;
  `,
  `
  -- Firebase social sign-in: link a Firebase provider identity (uid) to a
  -- local user, and let social-only users exist without a usable password.
  CREATE TABLE oauth_identities (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    provider_user_id TEXT NOT NULL,
    email TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(provider, provider_user_id)
  );
  CREATE INDEX idx_oauth_identities_user ON oauth_identities(user_id);
  CREATE INDEX idx_oauth_identities_provider ON oauth_identities(provider, provider_user_id);

  CREATE TABLE users_new (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  );
  INSERT INTO users_new (id, email, name, password_hash, role, created_at)
    SELECT id, email, name, password_hash, role, created_at FROM users;
  DROP TABLE users;
  ALTER TABLE users_new RENAME TO users;
  `,
];

export function migrate(db: Database): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);',
  );
  const row = db.get<{ version: number | null }>('SELECT MAX(version) AS version FROM _migrations');
  const current = row?.version ?? 0;
  for (let i = current; i < MIGRATIONS.length; i += 1) {
    const sql = MIGRATIONS[i];
    if (!sql) continue;
    db.transaction(() => {
      db.exec(sql);
      db.run(
        'INSERT INTO _migrations (version, applied_at) VALUES (?, ?)',
        i + 1,
        new Date().toISOString(),
      );
    });
  }
}
