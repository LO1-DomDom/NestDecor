import { useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { FlowStep } from '../types/draft';
import {
    ApiRequestError,
    fetchJobStatus,
    JobStatusResponse,
} from '../services/analysisApi';

interface UseJobPollerOptions {
    jobId: string | null;
    deviceId: string;
    step: FlowStep;
    enabled?: boolean;
    maxDelayMs?: number;
    onStatus?: (res: JobStatusResponse) => void;
    onSucceeded?: (res: JobStatusResponse) => void;
    onFailed?: (res: JobStatusResponse) => void;
    onRejected?: (res: JobStatusResponse) => void;
    onJobLost?: (err: ApiRequestError) => void;
}

function isTransientError(err: unknown): boolean {
    if (err instanceof ApiRequestError) {
        return err.status === 429 || err.status === 502 || err.status === 503 || err.status === 504 || err.status >= 500;
    }
    return true;
}

function normalizeAppState(state: string | null | undefined): AppStateStatus {
    if (
        state === 'active' ||
        state === 'background' ||
        state === 'inactive' ||
        state === 'unknown' ||
        state === 'extension'
    ) {
        return state;
    }
    return 'active';
}

export function useJobPoller({
    jobId,
    deviceId,
    step,
    enabled = true,
    maxDelayMs = 8000,
    onStatus,
    onSucceeded,
    onFailed,
    onRejected,
    onJobLost,
}: UseJobPollerOptions) {
    const [appState, setAppState] = useState<AppStateStatus>(() =>
        normalizeAppState(AppState.currentState)
    );
    const [attempt, setAttempt] = useState(0);
    const [isPolling, setIsPolling] = useState(false);
    const [lastError, setLastError] = useState<string | null>(null);

    const callbacksRef = useRef({ onStatus, onSucceeded, onFailed, onRejected, onJobLost });
    callbacksRef.current = { onStatus, onSucceeded, onFailed, onRejected, onJobLost };

    useEffect(() => {
        const sub = AppState.addEventListener('change', (nextState) => {
            setAppState(nextState);
        });
        return () => sub.remove();
    }, []);

    useEffect(() => {
        setAttempt(0);
        setLastError(null);
    }, [jobId]);

    useEffect(() => {
        const shouldPoll =
            enabled && Boolean(jobId) && step === 'Analyzing' && appState === 'active';

        if (!shouldPoll || !jobId) {
            setIsPolling(false);
            return;
        }

        let cancelled = false;
        let timerId: ReturnType<typeof setTimeout> | null = null;
        let currentDelayMs = 2000;
        let errAttempt = 0;

        const scheduleNext = (delayMs: number) => {
            if (cancelled) return;
            timerId = setTimeout(runTick, delayMs);
        };

        const runTick = async () => {
            if (cancelled) return;
            setIsPolling(true);

            try {
                const res = await fetchJobStatus(jobId, deviceId);
                if (cancelled) return;

                setLastError(null);
                errAttempt = 0;
                setAttempt(0);
                callbacksRef.current.onStatus?.(res);

                if (res.status === 'succeeded') {
                    setIsPolling(false);
                    callbacksRef.current.onSucceeded?.(res);
                    return;
                }
                if (res.status === 'rejected') {
                    setIsPolling(false);
                    callbacksRef.current.onRejected?.(res);
                    return;
                }
                if (res.status === 'failed') {
                    setIsPolling(false);
                    callbacksRef.current.onFailed?.(res);
                    return;
                }

                const serverHint = res.pollAfterMs > 0 ? res.pollAfterMs : currentDelayMs;
                currentDelayMs = Math.min(maxDelayMs, Math.max(2000, serverHint));
                scheduleNext(currentDelayMs);
                currentDelayMs = Math.min(maxDelayMs, Math.round(currentDelayMs * 1.5));
            } catch (err: unknown) {
                if (cancelled) return;

                if (err instanceof ApiRequestError && err.status === 404 && err.code === 'JOB_NOT_FOUND') {
                    setIsPolling(false);
                    setLastError('JOB_NOT_FOUND');
                    callbacksRef.current.onJobLost?.(err);
                    return;
                }

                const message = err instanceof Error ? err.message : String(err);
                setLastError(message);

                if (!isTransientError(err)) {
                    setIsPolling(false);
                    callbacksRef.current.onFailed?.({
                        jobId,
                        status: 'failed',
                        clientState: 'Failed',
                        attempt: 1,
                        stage: 'done',
                        pollAfterMs: 0,
                        createdAt: '',
                        updatedAt: '',
                        expiresAt: '',
                        error: { code: 'UPSTREAM_ERROR', message, retryable: false },
                    });
                    return;
                }

                errAttempt += 1;
                setAttempt(errAttempt);

                const retryAfter = err instanceof ApiRequestError ? err.retryAfterMs : undefined;
                const backoff = Math.min(maxDelayMs, 2000 * 1.5 ** Math.min(errAttempt, 5));
                const nextDelay = retryAfter && retryAfter > 0 ? Math.min(retryAfter, 30000) : backoff;
                scheduleNext(nextDelay);
            }
        };

        runTick();

        return () => {
            cancelled = true;
            if (timerId) clearTimeout(timerId);
        };
    }, [jobId, deviceId, step, enabled, appState, maxDelayMs]);

    return {
        isPolling,
        isForeground: appState === 'active',
        attempt,
        lastError,
    };
}