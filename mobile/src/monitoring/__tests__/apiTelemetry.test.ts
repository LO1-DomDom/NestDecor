import { normalizeEndpoint, SLOW_CALL_MS, withApiTelemetry } from '../apiTelemetry';
import { MonitoringEventName } from '../types';

type Tracked = { name: MonitoringEventName; props?: Record<string, unknown> };

function clock() {
    let t = 0;
    return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('normalizeEndpoint', () => {
    it('removes job ids and query strings so metrics group by route', () => {
        expect(normalizeEndpoint('/api/analysis-jobs')).toBe('/api/analysis-jobs');
        expect(normalizeEndpoint('/api/analysis-jobs/job_abc123')).toBe('/api/analysis-jobs/:id');
        expect(normalizeEndpoint('/api/analysis-jobs/job_abc123/retry?x=1')).toBe(
            '/api/analysis-jobs/:id/retry'
        );
    });
});

describe('withApiTelemetry', () => {
    it('records status, duration and replay flag on success', async () => {
        const tracked: Tracked[] = [];
        const c = clock();
        const result = await withApiTelemetry(
            (n, p) => tracked.push({ name: n, props: p }),
            { method: 'post', path: '/api/analysis-jobs' },
            async () => {
                c.advance(1200);
                return { status: 202, replayed: true };
            },
            (r) => r,
            c.now
        );
        expect(result.status).toBe(202);
        expect(tracked[0]).toEqual({
            name: 'api_request',
            props: {
                endpoint: '/api/analysis-jobs',
                method: 'POST',
                attempt: 1,
                status: 202,
                ok: true,
                duration_ms: 1200,
                replayed: true,
                slow: false,
            },
        });
    });

    it('skips successful polls but still records failed ones', async () => {
        const tracked: Tracked[] = [];
        const meta = { method: 'GET', path: '/api/analysis-jobs/job_1', skipSuccess: true };
        await withApiTelemetry((n, p) => tracked.push({ name: n, props: p }), meta, async () => ({ status: 200 }), (r) => r);
        expect(tracked).toHaveLength(0);
        await expect(
            withApiTelemetry((n, p) => tracked.push({ name: n, props: p }), meta, async () => {
                throw Object.assign(new Error('x'), { status: 503 });
            })
        ).rejects.toThrow();
        expect(tracked).toHaveLength(1);
        expect(tracked[0].props).toMatchObject({ status: 503, ok: false });
    });

    it('tags simulated-failure calls with the debug scenario', async () => {
        const tracked: Tracked[] = [];
        await withApiTelemetry(
            (n, p) => tracked.push({ name: n, props: p }),
            { method: 'POST', path: '/api/analysis-jobs', scenario: 'http_503' },
            async () => ({ status: 202 }),
            (r) => r
        );
        expect(tracked[0].props?.scenario).toBe('http_503');
    });

    it('records ApiError status and code, and rethrows', async () => {
        const tracked: Tracked[] = [];
        const err = Object.assign(new Error('x'), { status: 429, code: 'TOO_MANY_JOBS' });
        await expect(
            withApiTelemetry(
                (n, p) => tracked.push({ name: n, props: p }),
                { method: 'POST', path: '/api/analysis-jobs', attempt: 2 },
                async () => {
                    throw err;
                }
            )
        ).rejects.toBe(err);
        expect(tracked[0].props).toMatchObject({
            ok: false,
            status: 429,
            error_code: 'TOO_MANY_JOBS',
            attempt: 2,
        });
    });

    it('treats a missing HTTP status as a network error and flags slow calls', async () => {
        const tracked: Tracked[] = [];
        const c = clock();
        await expect(
            withApiTelemetry(
                (n, p) => tracked.push({ name: n, props: p }),
                { method: 'GET', path: '/api/analysis-jobs/job_1' },
                async () => {
                    c.advance(SLOW_CALL_MS + 1);
                    throw new TypeError('Network request failed');
                },
                undefined,
                c.now
            )
        ).rejects.toThrow('Network request failed');
        expect(tracked[0].props).toMatchObject({
            endpoint: '/api/analysis-jobs/:id',
            status: 0,
            ok: false,
            error_code: 'NETWORK_ERROR',
            slow: true,
        });
    });
});
