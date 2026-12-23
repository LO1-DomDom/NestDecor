import { AnalysisOutcome, FlowStepName, MonitoringEventName } from './types';

/**
 * Turns flow-state-machine transitions into monitoring events.
 * It only depends on the *shape* of the draft and event, so it keeps working
 * if flowMachine.ts changes. It contains no React Native imports, so it is
 * unit-testable in plain Node.
 */
export interface DraftLike {
    step: FlowStepName;
    phase?: 'observe' | 'needs' | 'plan';
    imageMissing: boolean;
    prompt: string;
    budget: number | null;
}

export interface FlowEventLike {
    type: string;
    /** Machine-readable error code such as AI_TIMEOUT or TOO_DARK. Never free text. */
    reason?: string;
    errorMessage?: string;
}

export interface TransitionLike {
    accepted: boolean;
    reason?: string;
    draft: DraftLike;
}

export type TrackFn = (name: MonitoringEventName, props?: Record<string, unknown>) => void;

const CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,40}$/;

/** Only machine codes may leave the device; anything that looks like text is dropped. */
export function asCode(value: string | undefined): string | null {
    if (!value) return null;
    // Blocked-transition reasons look like "INVALID_TRANSITION:Ready->START_UPLOAD".
    const head = value.split(':')[0];
    return CODE_PATTERN.test(head) ? head : null;
}

export interface FlowTelemetry {
    onTransition(prev: DraftLike, event: FlowEventLike, result: TransitionLike): void;
    /** Call once per status poll so analysis_finished can report how many polls it took. */
    onPoll(): void;
    /** Call when the user sees the result screen. */
    onResultViewed(): void;
}

export function createFlowTelemetry(track: TrackFn, now: () => number = Date.now): FlowTelemetry {
    let startedAt: number | null = null;
    let polls = 0;

    const finish = (outcome: AnalysisOutcome, code: string | null, phase?: DraftLike['phase']) => {
        const totalMs = startedAt === null ? null : Math.max(0, now() - startedAt);
        track('analysis_finished', {
            ...(phase ? { phase } : {}),
            outcome,
            error_code: code,
            total_ms: totalMs,
            polls,
        });
        startedAt = null;
        polls = 0;
    };

    return {
        onTransition(prev, event, result) {
            if (!result.accepted) {
                if (event.type === 'START_UPLOAD' || event.type === 'RETRY_UPLOAD') {
                    track('upload_blocked', {
                        reason: asCode(result.reason) ?? 'UNKNOWN',
                        step: prev.step,
                    });
                }
                return;
            }

            switch (event.type) {
                case 'IMAGE_SET':
                    track('photo_selected', { step: prev.step });
                    break;
                case 'ACCEPT_CONSENT':
                    track('consent_accepted');
                    break;
                case 'START_UPLOAD':
                    startedAt = now();
                    polls = 0;
                    track('analyze_tapped', {
                        ...(prev.phase ? { phase: prev.phase } : {}),
                        has_prompt: result.draft.prompt.trim().length > 0,
                        has_budget: result.draft.budget !== null,
                    });
                    break;
                case 'RETRY_UPLOAD':
                    startedAt = now();
                    polls = 0;
                    track('retry_tapped', { from_step: prev.step });
                    break;
                case 'PAUSE_FLOW':
                    if (prev.step === 'Uploading' || prev.step === 'Analyzing') {
                        track('flow_interrupted', { step: prev.step });
                    }
                    break;
                case 'RESUME_FLOW':
                    if (prev.step === 'Paused') {
                        track('flow_resumed', { to_step: result.draft.step });
                    }
                    break;
                case 'ANALYSIS_SUCCEEDED':
                    finish('succeeded', null, prev.phase);
                    break;
                case 'ANALYSIS_REJECTED':
                    finish('rejected', asCode(event.reason), prev.phase);
                    break;
                case 'ANALYSIS_FAILED':
                    // The API client should pass the contract error code (AI_TIMEOUT, ...) in
                    // `reason`; free-text errorMessage values are dropped by asCode.
                    finish('failed', asCode(event.reason ?? event.errorMessage), prev.phase);
                    break;
                default:
                    break;
            }
        },
        onPoll() {
            polls += 1;
        },
        onResultViewed() {
            track('result_viewed');
        },
    };
}
