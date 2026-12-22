import AsyncStorage from '@react-native-async-storage/async-storage';
import { MonitoringEvent, Sink } from '../types';

const LOG_KEY = '@nestdecor/monitoring_log_v1';
const MAX_EVENTS = 500;
const PERSIST_DELAY_MS = 1000;

/**
 * Keeps the last 500 events on the device. It is the fallback evidence when the
 * participant's phone is offline, and it lets the team export the raw data for
 * the analysis in the report (T3-05) without depending on a dashboard.
 */
export class LocalSink implements Sink {
    readonly name = 'local';
    private events: MonitoringEvent[] = [];
    private timer: ReturnType<typeof setTimeout> | null = null;

    async load(): Promise<void> {
        try {
            const raw = await AsyncStorage.getItem(LOG_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) this.events = parsed.slice(-MAX_EVENTS);
            }
        } catch {
            this.events = [];
        }
    }

    handleEvent(event: MonitoringEvent): void {
        this.events.push(event);
        if (this.events.length > MAX_EVENTS) {
            this.events.splice(0, this.events.length - MAX_EVENTS);
        }
        this.schedulePersist();
    }

    getEvents(): MonitoringEvent[] {
        return [...this.events];
    }

    exportJson(): string {
        return JSON.stringify(this.events, null, 2);
    }

    async clear(): Promise<void> {
        this.events = [];
        try {
            await AsyncStorage.removeItem(LOG_KEY);
        } catch {
            /* ignore */
        }
    }

    async flush(): Promise<void> {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        try {
            await AsyncStorage.setItem(LOG_KEY, JSON.stringify(this.events));
        } catch {
            /* ignore */
        }
    }

    private schedulePersist(): void {
        if (this.timer) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            void this.flush();
        }, PERSIST_DELAY_MS);
    }
}
