import { TrackFn } from './flowTelemetry';

/** Calls slower than this are flagged; on Render free tier that usually means a cold start. */
export const SLOW_CALL_MS = 8000;

/** "/api/analysis-jobs/job_abc123/retry" becomes "/api/analysis-jobs/:id/retry" (no ids in metrics). */
export function normalizeEndpoint(path: string): string {
    const clean = path.split('?')[0];
    return clean.replace(/\/analysis-jobs\/[^/]+/, '/analysis-jobs/:id');
}

export interface ApiCallMeta {
    method: string;
    path: string;
    /** 1 for the first try; the transport retry loop passes the attempt number. */
    attempt?: number;
    /** Value of the X-Debug-Scenario header when the team is simulating a failure. */
    scenario?: string | null;
    /**
     * Do not record successful calls (failures are always recorded).
     * Use for status polling, which fires every 2 s and would flood the log.
     */
    skipSuccess?: boolean;
}

export interface ApiResultInfo {
    status: number;
    replayed?: boolean;
}

/**
 * Wraps one HTTP call and emits an `api_request` event with status and duration.
 * Works with the reference client in docs/nestdecor-client.ts (ApiError has
 * `status` and `code`) and with any other fetch wrapper.
 */
export async function withApiTelemetry<T>(
    track: TrackFn,
    meta: ApiCallMeta,
    call: () => Promise<T>,
    describe: (result: T) => ApiResultInfo = () => ({ status: 200 }),
    now: () => number = Date.now
): Promise<T> {
    const started = now();
    const base = {
        endpoint: normalizeEndpoint(meta.path),
        method: meta.method.toUpperCase(),
        attempt: meta.attempt ?? 1,
        // Present only on simulated-failure calls, so the summary can exclude those sessions.
        ...(meta.scenario ? { scenario: meta.scenario } : {}),
    };
    try {
        const result = await call();
        const info = describe(result);
        const duration = now() - started;
        if (meta.skipSuccess && info.status < 400) return result;
        track('api_request', {
            ...base,
            status: info.status,
            ok: info.status < 400,
            duration_ms: duration,
            replayed: info.replayed ?? false,
            slow: duration > SLOW_CALL_MS,
        });
        return result;
    } catch (err) {
        const duration = now() - started;
        const e = err as { status?: unknown; code?: unknown };
        const status = typeof e?.status === 'number' ? e.status : 0; // 0 = no HTTP response (offline, DNS, timeout)
        const code = typeof e?.code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(e.code)
            ? e.code
            : status === 0
              ? 'NETWORK_ERROR'
              : null;
        track('api_request', {
            ...base,
            status,
            ok: false,
            duration_ms: duration,
            error_code: code,
            slow: duration > SLOW_CALL_MS,
        });
        throw err;
    }
}
