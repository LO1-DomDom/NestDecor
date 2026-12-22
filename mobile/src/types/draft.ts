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
  deviceId: string;
  imageUri: string | null;
  imageMissing: boolean;
  consentAccepted: boolean;
  consentTimestamp: string | null; // ISO-8601
  budget: number | null;
  minItems: number | null;
  maxItems: number | null;
  style: string; // 'auto' | 'minimalism' | 'scandinavian' | 'vintage'
  prompt: string;
  keepReplaceAdd: Record<string, DecorAction>;
  step: FlowStep;
  jobId: string | null;
  bootId: string | null;
  idempotencyKey: string | null;
  updatedAt: string;
  ratio?: number;
  result?: import('./plan').Result;
  choices?: import('./plan').Choice;
  excluded?: string[];
  failure?: { message: string; retryable: boolean };
}

export function createEmptyDraft(
  draftId = `draft_${Date.now()}`,
  deviceId = `device_${Date.now().toString(36)}`,
): RoomDraft {
  return {
    draftId,
    deviceId,
    imageUri: null,
    imageMissing: false,
    consentAccepted: false,
    consentTimestamp: null,
    budget: null,
    minItems: null,
    maxItems: null,
    style: 'auto',
    prompt: '',
    keepReplaceAdd: {},
    step: 'Editing',
    jobId: null,
    bootId: null,
    idempotencyKey: null,
    updatedAt: new Date().toISOString(),
  };
}
