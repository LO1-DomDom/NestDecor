// Reference client for the NestDecor analysis-job contract (docs/API_STATE_CONTRACT.md).
// Plain TypeScript, no React Native imports: copy it into the app and adapt `makePhotoPart`.
// It implements: warm-up, idempotent POST with transport retries, polling with back-off,
// "job lost after restart" recovery, and retry of failed jobs. UI state belongs to the caller.

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'rejected' | 'failed';
export interface Job {
  jobId: string; status: JobStatus; clientState: 'Analyzing' | 'Succeeded' | 'Rejected' | 'Failed';
  attempt: number; pollAfterMs: number;
  result?: unknown; rejection?: { code: string; message: string };
  error?: { code: string; message: string; retryable: boolean };
}
export interface AnalysisRequest {
  idempotencyKey: string;               // one UUID per tap on "Analyze"; persist it with the draft
  photoUri: string; consentAcceptedAt: string;
  budgetVnd: number; minItems: number; maxItems: number;
  style?: string; prompt?: string; keepItems?: string[]; replaceItems?: string[]; addItems?: string[];
}
export class ApiError extends Error {
  status: number; code: string; retryAfterSec?: number;
  constructor(status: number, code: string, message: string, retryAfterSec?: number) {
    super(message); this.status = status; this.code = code; this.retryAfterSec = retryAfterSec;
  }
}

export interface ClientOptions {
  baseUrl: string; deviceId: string;
  /** Build the multipart "photo" part. React Native: { uri, name: 'room.jpg', type: 'image/jpeg' } as any. */
  makePhotoPart: (uri: string) => unknown;
  sleep?: (ms: number) => Promise<void>;
  onWaking?: (waking: boolean) => void;        // show "Waking up the server..." while true
  onPaused?: () => void;                        // retries exhausted: show the Paused banner
}

const TRANSIENT = new Set([502, 503, 504]);
const BACKOFF_MS = [2000, 4000, 8000, 16000];   // transport retries, same Idempotency-Key
const POLL_START_MS = 2000, POLL_MAX_MS = 8000, POLL_FACTOR = 1.5, POLL_SOFT_LIMIT_MS = 120_000;

export function createClient(o: ClientOptions) {
  const sleep = o.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const headers = (extra: Record<string, string> = {}) => ({ 'X-Device-Id': o.deviceId, ...extra });

  async function request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try { return await fetch(o.baseUrl + path, { ...init, signal: ctl.signal }); } finally { clearTimeout(timer); }
  }
  async function toError(res: Response) {
    let code = 'ERROR', message = res.statusText;
    try { const j = await res.json(); code = j.error?.code ?? code; message = j.error?.message ?? message; } catch { /* not JSON */ }
    return new ApiError(res.status, code, message, Number(res.headers.get('retry-after')) || undefined);
  }

  /** Same request, same key, retried on network errors and 502/503/504. Never retries 4xx. */
  async function withTransportRetry(send: () => Promise<Response>): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let res: Response | null = null;
      try { res = await send(); } catch { /* offline, timeout, DNS: treat like a transient error */ }
      if (res && !TRANSIENT.has(res.status)) { o.onWaking?.(false); return res; }
      if (attempt >= BACKOFF_MS.length) { o.onWaking?.(false); o.onPaused?.(); throw new ApiError(0, 'NETWORK_UNAVAILABLE', 'The server cannot be reached right now.'); }
      o.onWaking?.(true);
      await sleep(BACKOFF_MS[attempt]);
    }
  }

  const api = {
    /** Call when the form screen opens. Resolves with bootId; a different bootId than before means the server restarted. */
    async warmUp(): Promise<{ bootId: string }> {
      o.onWaking?.(true);
      try { const res = await withTransportRetry(() => request('/health', { headers: headers() }, 70_000)); return await res.json(); }
      finally { o.onWaking?.(false); }
    },

    async start(r: AnalysisRequest): Promise<Job> {
      const build = () => {
        const f = new FormData();
        f.append('photo', o.makePhotoPart(r.photoUri) as any);
        f.append('consentAcceptedAt', r.consentAcceptedAt);
        f.append('budgetVnd', String(r.budgetVnd)); f.append('minItems', String(r.minItems)); f.append('maxItems', String(r.maxItems));
        f.append('style', r.style ?? 'auto'); if (r.prompt) f.append('prompt', r.prompt);
        for (const [k, v] of [['keepItems', r.keepItems], ['replaceItems', r.replaceItems], ['addItems', r.addItems]] as const) if (v?.length) f.append(k, v.join(','));
        return f;
      };
      const res = await withTransportRetry(() => request('/api/analysis-jobs',
        { method: 'POST', headers: headers({ 'Idempotency-Key': r.idempotencyKey }), body: build() }, 90_000));
      if (res.status === 200 || res.status === 202) return res.json();
      throw await toError(res);   // 400/413/415/422 -> show the message; 429 -> wait err.retryAfterSec
    },

    async get(jobId: string): Promise<Job> {
      const res = await withTransportRetry(() => request(`/api/analysis-jobs/${jobId}`, { headers: headers() }, 30_000));
      if (res.ok) return res.json();
      throw await toError(res);   // 404 JOB_NOT_FOUND -> call start() again with the SAME key and photo
    },

    async retry(jobId: string): Promise<Job> {
      const res = await withTransportRetry(() => request(`/api/analysis-jobs/${jobId}/retry`, { method: 'POST', headers: headers() }, 30_000));
      if (res.ok) return res.json();
      throw await toError(res);   // 409 JOB_NOT_RETRYABLE
    },

    /**
     * Poll until the job leaves queued/running. Call only while the app is foregrounded and online;
     * cancel by passing an AbortSignal. `onSlow` fires once after 120 s ("taking longer than expected"); polling continues.
     */
    async waitForResult(jobId: string, opts: { signal?: AbortSignal; onUpdate?: (j: Job) => void; onSlow?: () => void } = {}): Promise<Job> {
      let delay = POLL_START_MS, waited = 0, slowSignalled = false;
      for (;;) {
        if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED', 'Polling cancelled.');
        const job = await api.get(jobId);
        opts.onUpdate?.(job);
        if (job.status !== 'queued' && job.status !== 'running') return job;
        if (!slowSignalled && waited >= POLL_SOFT_LIMIT_MS) { slowSignalled = true; opts.onSlow?.(); }
        const wait = Math.max(job.pollAfterMs, delay);
        await sleep(wait); waited += wait; delay = Math.min(POLL_MAX_MS, Math.round(delay * POLL_FACTOR));
      }
    },
  };
  return api;
}
