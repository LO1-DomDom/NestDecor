/**
 * Monitoring types for NestDecor (Assignment 3, section 4.3).
 *
 * Privacy rule: events may only carry the whitelisted, non-identifying
 * properties below. Never put photo URIs, free-text prompts, budgets or
 * any user-entered text into an event.
 */

export type MonitoringEventName =
    // --- Interaction: how users move through the main flow ---
    | 'app_opened'
    | 'draft_restored'
    | 'photo_selected'
    | 'consent_accepted'
    | 'analyze_tapped'
    | 'upload_blocked'
    | 'retry_tapped'
    | 'result_viewed'
    | 'item_action'
    | 'plan_saved'
    | 'product_link_opened'
    | 'flow_interrupted'
    | 'flow_resumed'
    // --- Reliability / performance ---
    | 'api_request'
    | 'analysis_finished'
    | 'server_restart_detected';

export type FlowStepName =
    | 'Editing'
    | 'ConsentPending'
    | 'Ready'
    | 'Uploading'
    | 'Analyzing'
    | 'Succeeded'
    | 'Rejected'
    | 'Failed'
    | 'Paused';

export type AnalysisOutcome = 'succeeded' | 'rejected' | 'failed';

/** Allowed property values: primitives only, so events stay flat and anonymous. */
export type PropValue = string | number | boolean | null;
export type EventProps = Record<string, PropValue>;

export interface MonitoringEvent {
    name: MonitoringEventName;
    props: EventProps;
    /** ISO-8601 */
    ts: string;
    sessionId: string;
    /** Random per-install id. Not derived from any device or account identifier. */
    anonId: string;
}

export interface Sink {
    readonly name: string;
    handleEvent(event: MonitoringEvent): void;
    handleError?(error: unknown, context: EventProps): void;
    flush?(): Promise<void>;
}

/** Property keys that are allowed to leave the device. Everything else is dropped. */
export const ALLOWED_PROP_KEYS: ReadonlySet<string> = new Set([
    'cold_start',
    'step',
    'phase',
    'image_missing',
    'source',
    'has_prompt',
    'has_budget',
    'reason',
    'attempt',
    'endpoint',
    'method',
    'status',
    'ok',
    'duration_ms',
    'error_code',
    'replayed',
    'slow',
    'outcome',
    'polls',
    'total_ms',
    'action',
    'away_ms',
    'from_step',
    'to_step',
    'scenario',
    'app_version',
]);
