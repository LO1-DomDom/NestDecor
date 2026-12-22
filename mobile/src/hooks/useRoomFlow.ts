import { useCallback, useRef, useState } from 'react';
import { RoomDraft } from '../types/draft';
import { FlowEvent, transitionDraft } from '../state/flowMachine';
import { saveDraftJson } from '../services/draftStorage';
import { createFlowTelemetry, track } from '../monitoring';

type DraftUpdate = RoomDraft | ((prev: RoomDraft) => RoomDraft);

export function useRoomFlow(initialDraft: RoomDraft) {
    const [draft, setDraftState] = useState<RoomDraft>(initialDraft);
    // The ref always holds the latest draft, so dispatch can compute the transition
    // outside React's state updater (no duplicate events in StrictMode, and the
    // accepted flag it returns is now correct).
    const draftRef = useRef<RoomDraft>(initialDraft);
    const uploadLockRef = useRef(false);
    const telemetry = useRef(createFlowTelemetry(track)).current;

    const setDraft = useCallback((next: DraftUpdate) => {
        const value = typeof next === 'function' ? next(draftRef.current) : next;
        draftRef.current = value;
        setDraftState(value);
    }, []);

    const dispatch = useCallback(
        (event: FlowEvent): boolean => {
            const prev = draftRef.current;
            const result = transitionDraft(prev, event);
            telemetry.onTransition(prev, event, result);
            if (result.draft !== prev) setDraft(result.draft);
            return result.accepted;
        },
        [setDraft, telemetry]
    );

    const triggerUpload = useCallback(
        async (uploadFn: (currentDraft: RoomDraft) => Promise<{ jobId: string }>) => {
            const current = draftRef.current;
            if (uploadLockRef.current || current.step === 'Uploading') {
                telemetry.onTransition(
                    current,
                    { type: 'START_UPLOAD' },
                    { accepted: false, reason: 'ALREADY_UPLOADING', draft: current }
                );
                return null;
            }

            const startRes = transitionDraft(current, { type: 'START_UPLOAD' });
            telemetry.onTransition(current, { type: 'START_UPLOAD' }, startRes);
            if (!startRes.accepted) {
                setDraft(startRes.draft);
                return null;
            }

            uploadLockRef.current = true;
            setDraft(startRes.draft);
            try {
                await saveDraftJson(startRes.draft);
                const { jobId } = await uploadFn(startRes.draft);
                const nextRes = transitionDraft(startRes.draft, { type: 'UPLOAD_SUCCESS', jobId });
                setDraft(nextRes.draft);
                await saveDraftJson(nextRes.draft).catch(() => {});
                return jobId;
            } catch (err: unknown) {
                const e = err as { status?: number; code?: string } | null | undefined;
                // Per the API contract a 422 means IDEMPOTENCY_KEY_REUSED, not "photo rejected".
                // Rejection arrives later as a job with status "rejected" (see Task 3 notes).
                const failEvent: FlowEvent & { reason?: string } = {
                    type: 'ANALYSIS_FAILED',
                    errorMessage: e?.code,
                };
                const failRes = transitionDraft(startRes.draft, failEvent);
                telemetry.onTransition(startRes.draft, { type: 'ANALYSIS_FAILED', reason: e?.code }, failRes);
                setDraft(failRes.draft);
                await saveDraftJson(failRes.draft).catch(() => {});
                throw err;
            } finally {
                uploadLockRef.current = false;
            }
        },
        [setDraft, telemetry]
    );

    const isUploadLocked = draft.step === 'Uploading' || uploadLockRef.current;

    return { draft, setDraft, dispatch, triggerUpload, isUploadLocked, telemetry };
}
