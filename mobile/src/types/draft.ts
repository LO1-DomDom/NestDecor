export type FlowStep =
    | 'Editing'
    | 'ConsentPending'
    | 'Ready'
    | 'Uploading'
    | 'Analyzing'
    | 'Succeeded'
    | 'Failed'
    | 'Rejected'
    | 'Paused';

export type DecorAction = 'keep' | 'replace' | 'add';

export interface RoomDraft {
    draftId: string;
    imageUri: string | null;
    imageMissing: boolean;
    consentAccepted: boolean;
    consentTimestamp: string | null; // ISO-8601
    budget: number | null;
    minItems: number | null;
    maxItems: number | null;
    style: string;
    prompt: string;
    keepReplaceAdd: Record<string, DecorAction>;
    step: FlowStep;
    jobId: string | null;
    idempotencyKey: string | null;
    updatedAt: string;
}

export function createEmptyDraft(draftId = `draft_${Date.now()}`): RoomDraft {
    return {
        draftId,
        imageUri: null,
        imageMissing: false,
        consentAccepted: false,
        consentTimestamp: null,
        budget: null,
        minItems: null,
        maxItems: null,
        style: '',
        prompt: '',
        keepReplaceAdd: {},
        step: 'Editing',
        jobId: null,
        idempotencyKey: null,
        updatedAt: new Date().toISOString(),
    };
}