import AsyncStorage from '@react-native-async-storage/async-storage';
import { LocalSink } from '../sinks/localSink';
import { MonitoringEvent } from '../types';

const ev = (i: number): MonitoringEvent => ({
    name: 'app_opened',
    props: { attempt: i },
    ts: new Date(i * 1000).toISOString(),
    sessionId: 's',
    anonId: 'a',
});

describe('LocalSink', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
    });

    it('keeps only the newest 500 events', () => {
        const sink = new LocalSink();
        for (let i = 0; i < 520; i++) sink.handleEvent(ev(i));
        const events = sink.getEvents();
        expect(events).toHaveLength(500);
        expect(events[0].props.attempt).toBe(20);
        expect(events[499].props.attempt).toBe(519);
        void sink.flush();
    });

    it('persists on flush and reloads after an app restart', async () => {
        const first = new LocalSink();
        first.handleEvent(ev(1));
        first.handleEvent(ev(2));
        await first.flush();

        const second = new LocalSink();
        await second.load();
        expect(second.getEvents().map((e) => e.props.attempt)).toEqual([1, 2]);
        expect(JSON.parse(second.exportJson())).toHaveLength(2);
    });

    it('clear() empties memory and storage', async () => {
        const sink = new LocalSink();
        sink.handleEvent(ev(1));
        await sink.flush();
        await sink.clear();
        const again = new LocalSink();
        await again.load();
        expect(again.getEvents()).toHaveLength(0);
    });

    it('survives corrupt stored data', async () => {
        await AsyncStorage.setItem('@nestdecor/monitoring_log_v1', '{not json');
        const sink = new LocalSink();
        await expect(sink.load()).resolves.toBeUndefined();
        expect(sink.getEvents()).toEqual([]);
    });
});
