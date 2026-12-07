export interface PolicyRequest {
  mode: 'user_defined' | 'agent_decides' | 'hybrid';
  allowedTools: string[];
  deniedTools: string[];
  preApprovedTools: string[];
  tool: {
    slug: string;
    sensitivity: 'low' | 'medium' | 'high';
    requiresApproval: boolean;
    enabled: boolean;
  };
  callCount: number;
  maxCalls: number;
  hasApproval: boolean;
}

export interface PolicyDecision {
  allow: boolean;
  requiresApproval: boolean;
  reason: string;
  remainingCalls: number;
  engine: string;
}

export interface GraphValidationPayload {
  entryAgentKey: string;
  agents: Array<{
    key: string;
    name: string;
    modelRecordId: string;
    permissionMode: string;
    tools: string[];
    deniedTools: string[];
  }>;
  edges: Array<{ from: string; to: string; kind: string }>;
}

export interface GraphValidationResult {
  valid: boolean;
  errors: Array<{ code: string; message: string; path?: string | null }>;
}

export class PolicyClient {
  constructor(
    private readonly baseUrl: string | null,
    private readonly token: string = '',
  ) {}

  get enabled(): boolean {
    return Boolean(this.baseUrl);
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.token) headers['x-policy-token'] = this.token;
    return headers;
  }

  async health(): Promise<{ ok: boolean; detail: string }> {
    if (!this.baseUrl) return { ok: false, detail: 'not configured' };
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/health`, {
        headers: this.token ? { 'x-policy-token': this.token } : {},
        signal: AbortSignal.timeout(2000),
      });
      return { ok: response.ok, detail: response.ok ? 'policy engine online' : `HTTP ${response.status}` };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  async evaluate(request: PolicyRequest): Promise<PolicyDecision | null> {
    if (!this.baseUrl) return null;
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/v1/tools/decide`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as PolicyDecision;
      return { ...body, engine: body.engine || 'dotnet-policy-v1' };
    } catch {
      return null;
    }
  }

  async validateGraph(payload: GraphValidationPayload): Promise<GraphValidationResult | null> {
    if (!this.baseUrl) return null;
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/v1/graph/validate`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) return null;
      return (await response.json()) as GraphValidationResult;
    } catch {
      return null;
    }
  }
}
