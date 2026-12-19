import { useCallback, useRef, useState } from 'react';
import { RoomDraft } from '../types/draft';
import { FlowEvent, transitionDraft } from '../state/flowMachine';
import { saveDraftJson } from '../services/draftStorage';

export function useRoomFlow(initialDraft: RoomDraft) {
    const [draft, setDraft] = useState<RoomDraft>(initialDraft);
    const uploadLockRef = useRef(false);

    const dispatch = useCallback((event: FlowEvent): boolean => {
        let wasAccepted = false;
        setDraft((prev) => {
            const result = transitionDraft(prev, event);
            wasAccepted = result.accepted;
            return result.draft;
        });
        return wasAccepted;
    }, []);

    const triggerUpload = useCallback(
        async (uploadFn: (currentDraft: RoomDraft) => Promise<{ jobId: string }>) => {
            // Lớp khóa thứ 2: chặn 2 lần tap xảy ra trong cùng tick trước khi React re-render
            if (uploadLockRef.current || draft.step === 'Uploading') {
                return null;
            }

            const startRes = transitionDraft(draft, { type: 'START_UPLOAD' });
            if (!startRes.accepted) {
                setDraft(startRes.draft);
                return null;
            }

            uploadLockRef.current = true;
            setDraft(startRes.draft);
            await saveDraftJson(startRes.draft);

            try {
                const { jobId } = await uploadFn(startRes.draft);
                const nextRes = transitionDraft(startRes.draft, { type: 'UPLOAD_SUCCESS', jobId });
                setDraft(nextRes.draft);
                await saveDraftJson(nextRes.draft);
                return jobId;
            } catch (err: unknown) {
                const isRejected =
                    typeof err === 'object' &&
                    err !== null &&
                    'status' in err &&
                    (err as { status?: number }).status === 422;

                const failEvent: FlowEvent = isRejected
                    ? { type: 'ANALYSIS_REJECTED' }
                    : { type: 'ANALYSIS_FAILED' };

                const failRes = transitionDraft(startRes.draft, failEvent);
                setDraft(failRes.draft);
                await saveDraftJson(failRes.draft);
                throw err;
            } finally {
                uploadLockRef.current = false;
            }
        },
        [draft]
    );

    const isUploadLocked = draft.step === 'Uploading' || uploadLockRef.current;

    return {
        draft,
        setDraft,
        dispatch,
        triggerUpload,
        isUploadLocked,
    };
}