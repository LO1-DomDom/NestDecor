import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, AppStateStatus } from 'react-native';
import { loadConfig } from './config';
import { getOrCreateAnonId, randomId } from './ids';
import { createConsoleSink } from './sinks/consoleSink';
import { LocalSink } from './sinks/localSink';
import { createPostHogSink } from './sinks/posthogSink';
import { createSentrySink, initSentry } from './sinks/sentrySink';
import {
    ALLOWED_PROP_KEYS,
    EventProps,
    MonitoringEvent,
    MonitoringEventName,
    PropValue,
    Sink,
} from './types';

const ENABLED_KEY = '@nestdecor/monitoring_enabled_v1';

/** Drops every property that is not whitelisted or not a flat primitive. */
export function sanitizeProps(props: Record<string, unknown> | undefined): EventProps {
    const out: EventProps = {};
    if (!props) return out;
    for (const [key, value] of Object.entries(props)) {
        if (!ALLOWED_PROP_KEYS.has(key)) continue;
        if (value === null || typeof value === 'boolean' || typeof value === 'number') {
            out[key] = value as PropValue;
        } else if (typeof value === 'string') {
            // Keep strings short so free text can never ride along by accident.
            out[key] = value.length > 64 ? value.slice(0, 64) : value;
        }
    }
    return out;
}

export interface MonitorOptions {
    sinks: Sink[];
    anonId: string;
    sessionId?: string;
    now?: () => number;
    enabled?: boolean;
}

/** Testable core. The app uses the singleton helpers below. */
export class Monitor {
    private sinks: Sink[];
    private enabled: boolean;
    readonly anonId: string;
    readonly sessionId: string;
    private now: () => number;

    constructor(opts: MonitorOptions) {
        this.sinks = opts.sinks;
        this.anonId = opts.anonId;
        this.sessionId = opts.sessionId ?? randomId();
        this.now = opts.now ?? Date.now;
        this.enabled = opts.enabled ?? true;
    }

    setEnabled(enabled: boolean): void {
        this.enabled = enabled;
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    track(name: MonitoringEventName, props?: Record<string, unknown>): void {
        if (!this.enabled) return;
        const event: MonitoringEvent = {
            name,
            props: sanitizeProps(props),
            ts: new Date(this.now()).toISOString(),
            sessionId: this.sessionId,
            anonId: this.anonId,
        };
        for (const sink of this.sinks) {
            try {
                sink.handleEvent(event);
            } catch {
                // A broken sink must never break the app.
            }
        }
    }

    captureError(error: unknown, context?: Record<string, unknown>): void {
        if (!this.enabled) return;
        const safeContext = sanitizeProps(context);
        for (const sink of this.sinks) {
            try {
                sink.handleError?.(error, safeContext);
            } catch {
                /* ignore */
            }
        }
    }

    async flush(): Promise<void> {
        await Promise.all(
            this.sinks.map((s) => (s.flush ? s.flush().catch(() => undefined) : undefined))
        );
    }
}

// ---------------------------------------------------------------------------
// App-wide singleton
// ---------------------------------------------------------------------------

let instance: Monitor | null = null;
let initPromise: Promise<Monitor> | null = null;
let localSinkRef: LocalSink | null = null;
const pending: Array<() => void> = [];

export function initMonitoring(): Promise<Monitor> {
    if (initPromise) return initPromise;
    initPromise = (async () => {
        const config = loadConfig();
        const anonId = await getOrCreateAnonId();

        let enabled = true;
        try {
            enabled = (await AsyncStorage.getItem(ENABLED_KEY)) !== 'false';
        } catch {
            /* default on */
        }

        const local = new LocalSink();
        await local.load();
        localSinkRef = local;

        const sinks: Sink[] = [local];
        if (config.debugConsole) sinks.push(createConsoleSink());

        initSentry(config); // idempotent: safe if App.tsx already called it
        const sentry = createSentrySink(config);
        if (sentry) sinks.push(sentry);

        const posthog = createPostHogSink(config);
        if (posthog) sinks.push(posthog);

        const monitor = new Monitor({ sinks, anonId, enabled });
        instance = monitor;

        // Send whatever is queued when the app goes to the background.
        AppState.addEventListener('change', (state: AppStateStatus) => {
            if (state === 'background' || state === 'inactive') {
                void monitor.flush();
            }
        });

        pending.splice(0).forEach((run) => run());
        monitor.track('app_opened', { cold_start: true, app_version: config.appVersion });
        return monitor;
    })();
    return initPromise;
}

/** Safe to call before initMonitoring() has finished: the call is queued. */
export function track(name: MonitoringEventName, props?: Record<string, unknown>): void {
    if (instance) {
        instance.track(name, props);
    } else {
        pending.push(() => instance?.track(name, props));
    }
}

export function captureError(error: unknown, context?: Record<string, unknown>): void {
    if (instance) {
        instance.captureError(error, context);
    } else {
        pending.push(() => instance?.captureError(error, context));
    }
}

export async function setMonitoringEnabled(enabled: boolean): Promise<void> {
    instance?.setEnabled(enabled);
    try {
        await AsyncStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');
    } catch {
        /* ignore */
    }
}

export function getLocalLog(): LocalSink | null {
    return localSinkRef;
}

export function flushMonitoring(): Promise<void> {
    return instance ? instance.flush() : Promise.resolve();
}
