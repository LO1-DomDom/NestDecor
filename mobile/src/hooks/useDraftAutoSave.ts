import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { RoomDraft } from '../types/draft';
import { saveDraftJson } from '../services/draftStorage';

export function useDraftAutoSave(
  draft: RoomDraft | null,
  debounceMs = 400,
  onFailure?: () => void,
): void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraftRef = useRef<RoomDraft | null>(draft);
  const failure = useRef(onFailure);
  useEffect(() => {
    failure.current = onFailure;
  }, [onFailure]);

  useEffect(() => {
    latestDraftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (!draft) return;

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      saveDraftJson(latestDraftRef.current as RoomDraft).catch(() => {
        failure.current?.();
      });
    }, debounceMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [draft, debounceMs]);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (
          (nextState === 'inactive' || nextState === 'background') &&
          latestDraftRef.current
        ) {
          if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
          }
          saveDraftJson(latestDraftRef.current).catch(() => {
            failure.current?.();
          });
        }
      },
    );

    return () => {
      subscription.remove();
    };
  }, []);
}
