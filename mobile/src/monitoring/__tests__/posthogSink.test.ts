import { PostHogSink } from '../sinks/posthogSink';
import { MonitoringEvent } from '../types';

const ev = (name: MonitoringEvent['name'], props = {}): MonitoringEvent => ({
    name,
    props,
    ts: '2026-12-20T10:00:00.000Z',
    sessionId: 'sess-1',
    anonId: 'anon-1',
});

describe('PostHogSink', () => {
    it('posts a batch to /batch/ with anonymous properties', async () => {
        const calls: Array<{ url: string; body: any }> = [];
        const sink = new PostHogSink({
            apiKey: 'phc_test',
            host: 'https://eu.i.posthog.com/',
            appVersion: '1.0.0',
            batchSize: 2,
            fetchImpl: async (url, init) => {
                calls.push({ url, body: JSON.parse(init.body) });
                return { ok: true };
            },
        });
        sink.handleEvent(ev('app_opened'));
        sink.handleEvent(ev('analysis_finished', { outcome: 'succeeded', total_ms: 4200 }));
        await sink.flush();
        sink.dispose();

        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe('https://eu.i.posthog.com/batch/');
        expect(calls[0].body.api_key).toBe('phc_test');
        expect(calls[0].body.batch).toHaveLength(2);
        expect(calls[0].body.batch[1]).toMatchObject({
            event: 'analysis_finished',
            properties: {
                outcome: 'succeeded',
                total_ms: 4200,
                distinct_id: 'anon-1',
                $session_id: 'sess-1',
                $process_person_profile: false,
            },
        });
    });

    it('keeps events when the network is down and sends them next time', async () => {
        let online = false;
        const sent: any[] = [];
        const sink = new PostHogSink({
            apiKey: 'k',
            host: 'https://h',
            appVersion: '1',
            batchSize: 100,
            fetchImpl: async (_url, init) => {
                if (!online) throw new TypeError('Network request failed');
                sent.push(JSON.parse(init.body));
                return { ok: true };
            },
        });
        sink.handleEvent(ev('app_opened'));
        await sink.flush(); // fails, requeued
        expect(sent).toHaveLength(0);
        online = true;
        await sink.flush();
        sink.dispose();
        expect(sent).toHaveLength(1);
        expect(sent[0].batch).toHaveLength(1);
    });

    it('caps the offline queue', async () => {
        let received = 0;
        const sink = new PostHogSink({
            apiKey: 'k',
            host: 'https://h',
            appVersion: '1',
            batchSize: 1000,
            maxQueue: 5,
            fetchImpl: async (_u, init) => {
                received = JSON.parse(init.body).batch.length;
                return { ok: true };
            },
        });
        for (let i = 0; i < 20; i++) sink.handleEvent(ev('app_opened'));
        await sink.flush();
        sink.dispose();
        expect(received).toBe(5);
    });
});
