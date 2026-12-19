import { FlowStep, RoomDraft } from '../types/draft';

export type FlowEvent =
    | { type: 'IMAGE_SET'; imageUri: string }
    | { type: 'IMAGE_MISSING' }
    | { type: 'REQUEST_CONSENT' }
    | { type: 'ACCEPT_CONSENT'; timestamp?: string }
    | { type: 'REVOKE_CONSENT' }
    | { type: 'START_UPLOAD'; idempotencyKey?: string }
    | { type: 'UPLOAD_SUCCESS'; jobId: string }
    | { type: 'ANALYSIS_SUCCEEDED' }
    | { type: 'ANALYSIS_FAILED'; errorMessage?: string }
    | { type: 'ANALYSIS_REJECTED'; reason?: string }
    | { type: 'PAUSE_FLOW' }
    | { type: 'RESUME_FLOW' }
    | { type: 'RETRY_UPLOAD' }
    | { type: 'RESET_TO_EDITING' };

export interface TransitionResult {
    draft: RoomDraft;
    accepted: boolean;
    reason?: string;
}

const ALLOWED_TRANSITIONS: Record<FlowStep, ReadonlySet<FlowEvent['type']>> = {
    Editing: new Set(['IMAGE_SET', 'IMAGE_MISSING', 'REQUEST_CONSENT', 'ACCEPT_CONSENT', 'PAUSE_FLOW']),
    ConsentPending: new Set(['IMAGE_SET', 'IMAGE_MISSING', 'ACCEPT_CONSENT', 'RESET_TO_EDITING', 'PAUSE_FLOW']),
    Ready: new Set(['IMAGE_SET', 'IMAGE_MISSING', 'REVOKE_CONSENT', 'START_UPLOAD', 'RESET_TO_EDITING', 'PAUSE_FLOW']),
    Uploading: new Set(['UPLOAD_SUCCESS', 'ANALYSIS_FAILED', 'ANALYSIS_REJECTED', 'PAUSE_FLOW']),
    Analyzing: new Set(['ANALYSIS_SUCCEEDED', 'ANALYSIS_FAILED', 'ANALYSIS_REJECTED', 'PAUSE_FLOW']),
    Succeeded: new Set(['RESET_TO_EDITING', 'IMAGE_SET']),
    Failed: new Set(['RETRY_UPLOAD', 'START_UPLOAD', 'RESET_TO_EDITING', 'IMAGE_SET', 'PAUSE_FLOW']),
    Rejected: new Set(['RESET_TO_EDITING', 'REQUEST_CONSENT', 'IMAGE_SET', 'PAUSE_FLOW']),
    Paused: new Set(['RESUME_FLOW', 'RESET_TO_EDITING', 'IMAGE_SET']),
};

function createIdempotencyKey(draftId: string): string {
    return `${draftId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function transitionDraft(draft: RoomDraft, event: FlowEvent): TransitionResult {
    // Khóa cứng double-tap / gọi trùng khi đang Uploading hoặc đã có jobId đang chạy
    if (event.type === 'START_UPLOAD' && draft.step === 'Uploading') {
        return { draft, accepted: false, reason: 'ALREADY_UPLOADING' };
    }

    if (!ALLOWED_TRANSITIONS[draft.step].has(event.type)) {
        return {
            draft,
            accepted: false,
            reason: `INVALID_TRANSITION:${draft.step}->${event.type}`,
        };
    }

    const now = new Date().toISOString();

    switch (event.type) {
        case 'IMAGE_SET':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    imageUri: event.imageUri,
                    imageMissing: false,
                    // Đổi ảnh phải bắt xác nhận consent lại từ đầu
                    consentAccepted: false,
                    consentTimestamp: null,
                    jobId: null,
                    idempotencyKey: null,
                    step: 'ConsentPending',
                    updatedAt: now,
                },
            };

        case 'IMAGE_MISSING':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    imageUri: null,
                    imageMissing: true,
                    consentAccepted: false,
                    consentTimestamp: null,
                    step: draft.jobId ? draft.step : 'Editing',
                    updatedAt: now,
                },
            };

        case 'REQUEST_CONSENT':
            if (!draft.imageUri || draft.imageMissing) {
                return { draft, accepted: false, reason: 'MISSING_IMAGE' };
            }
            return {
                accepted: true,
                draft: {
                    ...draft,
                    step: 'ConsentPending',
                    updatedAt: now,
                },
            };

        case 'ACCEPT_CONSENT':
            if (!draft.imageUri || draft.imageMissing) {
                return { draft, accepted: false, reason: 'MISSING_IMAGE' };
            }
            return {
                accepted: true,
                draft: {
                    ...draft,
                    consentAccepted: true,
                    consentTimestamp: event.timestamp ?? now,
                    step: 'Ready',
                    updatedAt: now,
                },
            };

        case 'REVOKE_CONSENT':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    consentAccepted: false,
                    consentTimestamp: null,
                    step: 'ConsentPending',
                    updatedAt: now,
                },
            };

        case 'START_UPLOAD':
        case 'RETRY_UPLOAD': {
            if (!draft.imageUri || draft.imageMissing) {
                return { draft, accepted: false, reason: 'MISSING_IMAGE' };
            }
            if (!draft.consentAccepted) {
                return {
                    accepted: false,
                    reason: 'CONSENT_REQUIRED',
                    draft: { ...draft, step: 'ConsentPending', updatedAt: now },
                };
            }
            return {
                accepted: true,
                draft: {
                    ...draft,
                    idempotencyKey:
                        event.type === 'START_UPLOAD'
                            ? event.idempotencyKey ?? draft.idempotencyKey ?? createIdempotencyKey(draft.draftId)
                            : draft.idempotencyKey ?? createIdempotencyKey(draft.draftId),
                    step: 'Uploading',
                    updatedAt: now,
                },
            };
        }

        case 'UPLOAD_SUCCESS':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    jobId: event.jobId,
                    step: 'Analyzing',
                    updatedAt: now,
                },
            };

        case 'ANALYSIS_SUCCEEDED':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    step: 'Succeeded',
                    updatedAt: now,
                },
            };

        case 'ANALYSIS_FAILED':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    step: 'Failed',
                    updatedAt: now,
                },
            };

        case 'ANALYSIS_REJECTED':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    step: 'Rejected',
                    updatedAt: now,
                },
            };

        case 'PAUSE_FLOW':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    step: 'Paused',
                    updatedAt: now,
                },
            };

        case 'RESUME_FLOW':
            if (draft.jobId) {
                return { accepted: true, draft: { ...draft, step: 'Analyzing', updatedAt: now } };
            }
            if (draft.imageUri && !draft.imageMissing && draft.consentAccepted) {
                return { accepted: true, draft: { ...draft, step: 'Ready', updatedAt: now } };
            }
            if (draft.imageUri && !draft.imageMissing) {
                return { accepted: true, draft: { ...draft, step: 'ConsentPending', updatedAt: now } };
            }
            return { accepted: true, draft: { ...draft, step: 'Editing', updatedAt: now } };

        case 'RESET_TO_EDITING':
            return {
                accepted: true,
                draft: {
                    ...draft,
                    jobId: null,
                    idempotencyKey: null,
                    step: 'Editing',
                    updatedAt: now,
                },
            };
    }
}