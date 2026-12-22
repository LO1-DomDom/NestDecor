import { MonitoringEvent } from './types';

/**
 * Turns raw monitoring events into the metrics used in the report.
 * Works on the local log export and on a PostHog export alike.
 * Definitions are documented in docs/MONITORING.md.
 */

export interface Percentiles {
    count: number;
    p50: number | null;
    p95: number | null;
}

export interface MonitoringSummary {
    users: number;
    sessions: number;
    interaction: {
        /** Sessions that reached each step at least once. */
        funnel: { photoSelected: number; consentAccepted: number; analyzeTapped: number; resultViewed: number };
        /** Sessions with result_viewed / sessions with analyze_tapped. null when nobody tapped. */
        taskCompletionRate: number | null;
        /** First funnel step with the largest session loss. */
        biggestDropOff: string | null;
        uploadBlocked: { total: number; byReason: Record<string, number> };
        interruptions: { interrupted: number; resumed: number; resumeRate: number | null };
    };
    reliability: {
        analysis: {
            total: number;
            succeeded: number;
            rejected: number;
            failed: number;
            /** succeeded / total. Rejected photos count as handled, not as failures; see failureRate. */
            successRate: number | null;
            /** failed / total (technical failures only). */
            failureRate: number | null;
            failedByCode: Record<string, number>;
            rejectedByCode: Record<string, number>;
            durationMs: Percentiles;
        };
        api: {
            total: number;
            errorRate: number | null;
            byStatus: Record<string, number>;
            slowCalls: number;
            durationMs: Percentiles;
            networkErrors: number;
        };
        retries: number;
    };
}

function bump(map: Record<string, number>, key: string): void {
    map[key] = (map[key] ?? 0) + 1;
}

export function percentile(values: number[], p: number): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    // Nearest-rank method.
    const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
    return sorted[rank - 1];
}

function pct(values: number[]): Percentiles {
    return { count: values.length, p50: percentile(values, 50), p95: percentile(values, 95) };
}

function ratio(num: number, den: number): number | null {
    return den === 0 ? null : num / den;
}

function num(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export interface SummarizeOptions {
    /**
     * Drop every session that used a debug failure scenario (X-Debug-Scenario).
     * Default true: simulated failures must not pollute real-user metrics.
     */
    excludeDebugSessions?: boolean;
}

export function summarizeEvents(
    allEvents: MonitoringEvent[],
    options: SummarizeOptions = {}
): MonitoringSummary {
    const debugSessions = new Set<string>();
    if (options.excludeDebugSessions ?? true) {
        for (const e of allEvents) {
            if (typeof e.props.scenario === 'string' && e.props.scenario !== '') {
                debugSessions.add(e.sessionId);
            }
        }
    }
    const events = allEvents.filter((e) => !debugSessions.has(e.sessionId));

    const users = new Set<string>();
    const sessions = new Set<string>();
    const reached: Record<string, Set<string>> = {
        photo_selected: new Set(),
        consent_accepted: new Set(),
        analyze_tapped: new Set(),
        result_viewed: new Set(),
    };

    const blocked = { total: 0, byReason: {} as Record<string, number> };
    let interrupted = 0;
    let resumed = 0;
    let retries = 0;

    const analysis = {
        total: 0,
        succeeded: 0,
        rejected: 0,
        failed: 0,
        failedByCode: {} as Record<string, number>,
        rejectedByCode: {} as Record<string, number>,
        durations: [] as number[],
    };
    const api = {
        total: 0,
        errors: 0,
        byStatus: {} as Record<string, number>,
        slow: 0,
        network: 0,
        durations: [] as number[],
    };

    for (const e of events) {
        users.add(e.anonId);
        sessions.add(e.sessionId);
        if (e.name in reached) reached[e.name].add(e.sessionId);

        switch (e.name) {
            case 'upload_blocked':
                blocked.total += 1;
                bump(blocked.byReason, String(e.props.reason ?? 'UNKNOWN'));
                break;
            case 'flow_interrupted':
                interrupted += 1;
                break;
            case 'flow_resumed':
                resumed += 1;
                break;
            case 'retry_tapped':
                retries += 1;
                break;
            case 'analysis_finished': {
                analysis.total += 1;
                const outcome = e.props.outcome;
                const code = String(e.props.error_code ?? 'UNKNOWN');
                if (outcome === 'succeeded') analysis.succeeded += 1;
                else if (outcome === 'rejected') {
                    analysis.rejected += 1;
                    bump(analysis.rejectedByCode, code);
                } else if (outcome === 'failed') {
                    analysis.failed += 1;
                    bump(analysis.failedByCode, code);
                }
                const ms = num(e.props.total_ms);
                if (ms !== null && outcome === 'succeeded') analysis.durations.push(ms);
                break;
            }
            case 'api_request': {
                api.total += 1;
                const status = num(e.props.status) ?? 0;
                bump(api.byStatus, status === 0 ? 'network' : String(status));
                if (e.props.ok === false) api.errors += 1;
                if (status === 0) api.network += 1;
                if (e.props.slow === true) api.slow += 1;
                const ms = num(e.props.duration_ms);
                if (ms !== null) api.durations.push(ms);
                break;
            }
            default:
                break;
        }
    }

    const f = {
        photoSelected: reached.photo_selected.size,
        consentAccepted: reached.consent_accepted.size,
        analyzeTapped: reached.analyze_tapped.size,
        resultViewed: reached.result_viewed.size,
    };

    const steps: Array<[string, number]> = [
        ['photo_selected', f.photoSelected],
        ['consent_accepted', f.consentAccepted],
        ['analyze_tapped', f.analyzeTapped],
        ['result_viewed', f.resultViewed],
    ];
    let biggestDropOff: string | null = null;
    let biggestLoss = 0;
    for (let i = 1; i < steps.length; i++) {
        const loss = steps[i - 1][1] - steps[i][1];
        if (loss > biggestLoss) {
            biggestLoss = loss;
            biggestDropOff = `${steps[i - 1][0]} -> ${steps[i][0]}`;
        }
    }

    return {
        users: users.size,
        sessions: sessions.size,
        interaction: {
            funnel: f,
            taskCompletionRate: ratio(f.resultViewed, f.analyzeTapped),
            biggestDropOff,
            uploadBlocked: blocked,
            interruptions: {
                interrupted,
                resumed,
                resumeRate: ratio(resumed, interrupted),
            },
        },
        reliability: {
            analysis: {
                total: analysis.total,
                succeeded: analysis.succeeded,
                rejected: analysis.rejected,
                failed: analysis.failed,
                successRate: ratio(analysis.succeeded, analysis.total),
                failureRate: ratio(analysis.failed, analysis.total),
                failedByCode: analysis.failedByCode,
                rejectedByCode: analysis.rejectedByCode,
                durationMs: pct(analysis.durations),
            },
            api: {
                total: api.total,
                errorRate: ratio(api.errors, api.total),
                byStatus: api.byStatus,
                slowCalls: api.slow,
                durationMs: pct(api.durations),
                networkErrors: api.network,
            },
            retries,
        },
    };
}

/** Plain-text report for the debug panel and for pasting into the report appendix. */
export function formatSummary(s: MonitoringSummary): string {
    const p = (v: number | null) => (v === null ? 'n/a' : `${(v * 100).toFixed(0)}%`);
    const ms = (v: number | null) => (v === null ? 'n/a' : `${(v / 1000).toFixed(1)}s`);
    const i = s.interaction;
    const r = s.reliability;
    return [
        `Users: ${s.users} | Sessions: ${s.sessions}`,
        `Funnel (sessions): photo ${i.funnel.photoSelected} > consent ${i.funnel.consentAccepted} > analyze ${i.funnel.analyzeTapped} > result ${i.funnel.resultViewed}`,
        `Task completion: ${p(i.taskCompletionRate)} | Biggest drop-off: ${i.biggestDropOff ?? 'none'}`,
        `Blocked upload attempts: ${i.uploadBlocked.total} ${JSON.stringify(i.uploadBlocked.byReason)}`,
        `Interruptions: ${i.interruptions.interrupted}, resumed: ${i.interruptions.resumed} (${p(i.interruptions.resumeRate)})`,
        `Analyses: ${r.analysis.total} (ok ${r.analysis.succeeded}, rejected ${r.analysis.rejected}, failed ${r.analysis.failed}) success ${p(r.analysis.successRate)}, failure ${p(r.analysis.failureRate)}`,
        `Analysis time p50/p95: ${ms(r.analysis.durationMs.p50)} / ${ms(r.analysis.durationMs.p95)}`,
        `API calls: ${r.api.total}, error rate ${p(r.api.errorRate)}, slow ${r.api.slowCalls}, network errors ${r.api.networkErrors}`,
        `API latency p50/p95: ${ms(r.api.durationMs.p50)} / ${ms(r.api.durationMs.p95)}`,
    ].join('\n');
}
