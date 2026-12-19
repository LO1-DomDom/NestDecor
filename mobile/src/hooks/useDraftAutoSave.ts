import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { RoomDraft } from '../types/draft';
import { saveDraftJson } from '../services/draftStorage';

export function useDraftAutoSave(draft: RoomDraft | null, debounceMs = 400): void {
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latestDraftRef = useRef<RoomDraft | null>(draft);
    const isFirstRenderRef = useRef(true);

    latestDraftRef.current = draft;

    useEffect(() => {
        if (!draft) return;

        if (isFirstRenderRef.current) {
            isFirstRenderRef.current = false;
            return;
        }

        if (timerRef.current) {
            clearTimeout(timerRef.current);
        }

        timerRef.current = setTimeout(() => {
            saveDraftJson(latestDraftRef.current as RoomDraft).catch((err) => {
                console.warn('[DraftAutoSave] Failed to save draft:', err);
            });
        }, debounceMs);

        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
        };
    }, [draft, debounceMs]);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
            if (
                (nextState === 'inactive' || nextState === 'background') &&
                latestDraftRef.current
            ) {
                if (timerRef.current) {
                    clearTimeout(timerRef.current);
                    timerRef.current = null;
                }
                saveDraftJson(latestDraftRef.current).catch((err) => {
                    console.warn('[DraftAutoSave] Flush on background failed:', err);
                });
            }
        });

        return () => {
            subscription.remove();
        };
    }, []);
}