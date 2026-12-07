export interface EvaluationRequestItem {
  id: string;
  label: string;
  content: string;
  latencyMs: number | null;
  outputTokens: number | null;
}

export interface EvaluationResponse {
  evaluator: string;
  responses: Array<{
    id: string;
    metrics: Array<{ key: string; label: string; value: number; unit: string; higherIsBetter: boolean }>;
    summary: string;
  }>;
  pairwise: Array<{ a: string; b: string; cosine: number; jaccard: number }>;
}

export class AiWorkerClient {
  constructor(private readonly baseUrl: string) {}

  private async call<T>(path: string, body: unknown, timeoutMs = 60_000): Promise<T> {
    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`AI worker HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    return (await response.json()) as T;
  }

  async health(): Promise<{ ok: boolean; detail: string }> {
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) return { ok: false, detail: `HTTP ${response.status}` };
      const body = (await response.json()) as { version?: string };
      return { ok: true, detail: `worker ${body.version ?? 'unknown'}` };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  evaluate(items: EvaluationRequestItem[], prompt: string): Promise<EvaluationResponse> {
    return this.call<EvaluationResponse>('/evaluate', { prompt, responses: items });
  }

  runPython(code: string, timeoutMs: number): Promise<{
    ok: boolean;
    stdout: string;
    stderr: string;
    exitCode: number;
    durationMs: number;
  }> {
    return this.call('/tools/python', { code, timeoutMs }, timeoutMs + 5000);
  }

  analyze(input: {
    rows: Array<Record<string, unknown>>;
    operation: 'describe' | 'correlation' | 'groupby' | 'aggregate';
    column?: string;
    groupBy?: string;
    metric?: string;
  }): Promise<{ ok: boolean; result: unknown }> {
    return this.call('/tools/analyze', input, 30_000);
  }

  tokenize(texts: string[]): Promise<{ tokens: number[]; method: string }> {
    return this.call('/tokenize', { texts }, 15_000);
  }
}
