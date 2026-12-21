import { formatSummary, percentile, summarizeEvents } from '../summary';
import { EventProps, MonitoringEvent, MonitoringEventName } from '../types';

let n = 0;
const ev = (
    anonId: string,
    sessionId: string,
    name: MonitoringEventName,
    props: EventProps = {}
): MonitoringEvent => ({
    name,
    props,
    ts: new Date(1_800_000_000_000 + n++ * 1000).toISOString(),
    sessionId,
    anonId,
});

describe('percentile', () => {
    it('uses nearest-rank', () => {
        expect(percentile([], 50)).toBeNull();
        expect(percentile([5], 95)).toBe(5);
        expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
        expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    });
});

describe('summarizeEvents', () => {
    const events: MonitoringEvent[] = [
        // Participant A: completes the flow
        ev('A', 's1', 'photo_selected'),
        ev('A', 's1', 'consent_accepted'),
        ev('A', 's1', 'analyze_tapped'),
        ev('A', 's1', 'api_request', { endpoint: '/api/analysis-jobs', status: 202, ok: true, duration_ms: 900 }),
        ev('A', 's1', 'analysis_finished', { outcome: 'succeeded', total_ms: 6000 }),
        ev('A', 's1', 'result_viewed'),
        // Participant B: double taps, AI times out, gives up
        ev('B', 's2', 'photo_selected'),
        ev('B', 's2', 'consent_accepted'),
        ev('B', 's2', 'analyze_tapped'),
        ev('B', 's2', 'upload_blocked', { reason: 'ALREADY_UPLOADING' }),
        ev('B', 's2', 'api_request', { endpoint: '/api/analysis-jobs', status: 503, ok: false, duration_ms: 12000, slow: true, error_code: 'UPSTREAM_ERROR' }),
        ev('B', 's2', 'analysis_finished', { outcome: 'failed', error_code: 'AI_TIMEOUT', total_ms: 45000 }),
        ev('B', 's2', 'flow_interrupted', { step: 'Analyzing' }),
        // Participant C: dark photo rejected, never taps analyze again
        ev('C', 's3', 'photo_selected'),
        ev('C', 's3', 'consent_accepted'),
        ev('C', 's3', 'analyze_tapped'),
        ev('C', 's3', 'analysis_finished', { outcome: 'rejected', error_code: 'TOO_DARK', total_ms: 3000 }),
        ev('C', 's3', 'flow_interrupted', { step: 'Analyzing' }),
        ev('C', 's3', 'flow_resumed', { to_step: 'Analyzing' }),
        // Participant D: stops before consent
        ev('D', 's4', 'photo_selected'),
    ];
    const s = summarizeEvents(events);

    it('counts users and sessions', () => {
        expect(s.users).toBe(4);
        expect(s.sessions).toBe(4);
    });

    it('computes the funnel and task completion rate per session', () => {
        expect(s.interaction.funnel).toEqual({
            photoSelected: 4,
            consentAccepted: 3,
            analyzeTapped: 3,
            resultViewed: 1,
        });
        expect(s.interaction.taskCompletionRate).toBeCloseTo(1 / 3);
        expect(s.interaction.biggestDropOff).toBe('analyze_tapped -> result_viewed');
    });

    it('summarises friction signals', () => {
        expect(s.interaction.uploadBlocked).toEqual({ total: 1, byReason: { ALREADY_UPLOADING: 1 } });
        expect(s.interaction.interruptions).toEqual({ interrupted: 2, resumed: 1, resumeRate: 0.5 });
    });

    it('computes analysis reliability separately for rejections and technical failures', () => {
        const a = s.reliability.analysis;
        expect(a).toMatchObject({ total: 3, succeeded: 1, rejected: 1, failed: 1 });
        expect(a.successRate).toBeCloseTo(1 / 3);
        expect(a.failureRate).toBeCloseTo(1 / 3);
        expect(a.failedByCode).toEqual({ AI_TIMEOUT: 1 });
        expect(a.rejectedByCode).toEqual({ TOO_DARK: 1 });
        // duration only counts successful analyses
        expect(a.durationMs).toEqual({ count: 1, p50: 6000, p95: 6000 });
    });

    it('computes API error rate, status mix and latency', () => {
        const api = s.reliability.api;
        expect(api.total).toBe(2);
        expect(api.errorRate).toBe(0.5);
        expect(api.byStatus).toEqual({ '202': 1, '503': 1 });
        expect(api.slowCalls).toBe(1);
        expect(api.durationMs.p50).toBe(900);
        expect(api.durationMs.p95).toBe(12000);
    });

    it('excludes sessions that used a debug failure scenario by default', () => {
        const withDebug = [
            ...events,
            ev('E', 's5', 'analyze_tapped'),
            ev('E', 's5', 'api_request', { status: 504, ok: false, duration_ms: 90000, scenario: 'http_504' }),
            ev('E', 's5', 'analysis_finished', { outcome: 'failed', error_code: 'GATEWAY_TIMEOUT', total_ms: 90000 }),
        ];
        const real = summarizeEvents(withDebug);
        expect(real.sessions).toBe(4);
        expect(real.reliability.analysis.failed).toBe(1);
        const all = summarizeEvents(withDebug, { excludeDebugSessions: false });
        expect(all.sessions).toBe(5);
        expect(all.reliability.analysis.failed).toBe(2);
    });

    it('returns null rates instead of NaN on empty input', () => {
        const empty = summarizeEvents([]);
        expect(empty.interaction.taskCompletionRate).toBeNull();
        expect(empty.reliability.analysis.successRate).toBeNull();
        expect(empty.reliability.api.errorRate).toBeNull();
        expect(formatSummary(empty)).toContain('n/a');
    });
});
