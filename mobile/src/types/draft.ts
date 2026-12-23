import { defaults } from './preferences';
export { objectLabelsForAction } from './preferences';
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

export type JobPhase = 'observe' | 'needs' | 'plan';

export type DecorAction = 'keep' | 'replace' | 'remove';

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
  phase: JobPhase;
  objectActions: Record<string, DecorAction>;
  step: FlowStep;
  jobId: string | null;
  bootId: string | null;
  idempotencyKey: string | null;
  updatedAt: string;
  ratio?: number;
  result?: import('./plan').Result;
  choices?: import('./plan').Choice;
  failure?: { message: string; retryable: boolean };
}

export function createEmptyDraft(
  draftId = `draft_${Date.now()}`,
  deviceId = `device_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
): RoomDraft {
  return {
    draftId,
    deviceId,
    imageUri: null,
    imageMissing: false,
    consentAccepted: false,
    consentTimestamp: null,
    ...defaults,
    prompt: '',
    phase: 'observe',
    objectActions: {},
    step: 'Editing',
    jobId: null,
    bootId: null,
    idempotencyKey: null,
    updatedAt: new Date().toISOString(),
  };
}

export function advancePhase(draft: RoomDraft, result: NonNullable<RoomDraft['result']>): Partial<RoomDraft> {
  if (draft.phase === 'plan') return { result, choices: {}, failure: undefined };
  return {
    phase: draft.phase === 'observe' ? 'needs' : 'plan',
    step: draft.consentAccepted ? 'Ready' : 'ConsentPending',
    jobId: null,
    idempotencyKey: null,
    result,
    choices: {},
    failure: undefined,
    objectActions: draft.phase === 'observe'
      ? Object.fromEntries((result.detectedObjects ?? []).map(o => [o.id, 'keep' as const]))
      : draft.objectActions,
  };
}
