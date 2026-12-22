import { MonitoringConfig } from '../config';
import { MonitoringEvent, Sink } from '../types';

type FetchLike = (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ ok: boolean }>;

export interface PostHogSinkOptions {
    apiKey: string;
    host: string;
    appVersion: string;
    fetchImpl?: FetchLike;
    batchSize?: number;
    flushIntervalMs?: number;
    maxQueue?: number;
}

/**
 * Minimal PostHog client over its public HTTP /batch/ API.
 * It avoids native modules, so it works in Expo Go and in the APK alike.
 * Events are anonymous: `$process_person_profile: false` stops PostHog from
 * creating person profiles, and distinct_id is a random per-install id.
 */
export class PostHogSink implements Sink {
    readonly name = 'posthog';
    private queue: MonitoringEvent[] = [];
    private timer: ReturnType<typeof setInterval> | null = null;
    private inFlight = false;
    private readonly opts: {
        apiKey: string;
        host: string;
        appVersion: string;
        fetchImpl: FetchLike;
        batchSize: number;
        flushIntervalMs: number;
        maxQueue: number;
    };

    constructor(options: PostHogSinkOptions) {
        this.opts = {
            apiKey: options.apiKey,
            host: options.host,
            appVersion: options.appVersion,
            fetchImpl: options.fetchImpl ?? ((url, init) => fetch(url, init)),
            batchSize: options.batchSize ?? 10,
            flushIntervalMs: options.flushIntervalMs ?? 5000,
            maxQueue: options.maxQueue ?? 200,
        };
    }

    handleEvent(event: MonitoringEvent): void {
        this.queue.push(event);
        if (this.queue.length > this.opts.maxQueue) {
            this.queue.splice(0, this.queue.length - this.opts.maxQueue);
        }
        if (this.queue.length >= this.opts.batchSize) {
            void this.flush();
        } else {
            this.ensureTimer();
        }
    }

    async flush(): Promise<void> {
        if (this.inFlight || this.queue.length === 0) return;
        this.inFlight = true;
        const batch = this.queue.splice(0, this.queue.length);
        try {
            const res = await this.opts.fetchImpl(`${this.opts.host.replace(/\/+$/, '')}/batch/`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    api_key: this.opts.apiKey,
                    batch: batch.map((e) => ({
                        event: e.name,
                        timestamp: e.ts,
                        properties: {
                            ...e.props,
                            distinct_id: e.anonId,
                            $session_id: e.sessionId,
                            $process_person_profile: false,
                            $lib: 'nestdecor-rn',
                            app_version: this.opts.appVersion,
                        },
                    })),
                }),
            });
            if (!res.ok) this.requeue(batch);
        } catch {
            // Offline or blocked: keep the events for the next attempt.
            this.requeue(batch);
        } finally {
            this.inFlight = false;
        }
    }

    private requeue(batch: MonitoringEvent[]): void {
        this.queue = [...batch, ...this.queue].slice(-this.opts.maxQueue);
    }

    private ensureTimer(): void {
        if (this.timer) return;
        this.timer = setInterval(() => {
            if (this.queue.length === 0) {
                if (this.timer) clearInterval(this.timer);
                this.timer = null;
                return;
            }
            void this.flush();
        }, this.opts.flushIntervalMs);
    }

    /** For tests and shutdown. */
    dispose(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }
}

export function createPostHogSink(config: MonitoringConfig): Sink | null {
    if (!config.posthogKey) return null;
    return new PostHogSink({
        apiKey: config.posthogKey,
        host: config.posthogHost,
        appVersion: config.appVersion,
    });
}
