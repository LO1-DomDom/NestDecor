import { Monitor, sanitizeProps } from '../monitor';
import { MonitoringEvent, Sink } from '../types';

function collectSink(): { sink: Sink; events: MonitoringEvent[]; errors: unknown[] } {
    const events: MonitoringEvent[] = [];
    const errors: unknown[] = [];
    return {
        events,
        errors,
        sink: {
            name: 'test',
            handleEvent: (e) => events.push(e),
            handleError: (err, ctx) => errors.push({ err, ctx }),
        },
    };
}

describe('sanitizeProps', () => {
    it('drops keys that are not whitelisted (no photo uri, no prompt text)', () => {
        const out = sanitizeProps({
            step: 'Ready',
            imageUri: 'file:///private/photo.jpg',
            prompt: 'phòng của tôi ở 123 Lý Thường Kiệt',
            budget: 3000000,
            ok: true,
        });
        expect(out).toEqual({ step: 'Ready', ok: true });
    });

    it('drops objects and arrays, truncates long strings', () => {
        const out = sanitizeProps({
            reason: 'x'.repeat(200),
            action: { nested: true },
            attempt: [1, 2],
            duration_ms: 1234,
        });
        expect((out.reason as string).length).toBe(64);
        expect(out.action).toBeUndefined();
        expect(out.attempt).toBeUndefined();
        expect(out.duration_ms).toBe(1234);
    });
});

describe('Monitor', () => {
    it('stamps events with anon id, session id and ISO time, and sanitizes props', () => {
        const { sink, events } = collectSink();
        const m = new Monitor({ sinks: [sink], anonId: 'anon-1', sessionId: 's-1', now: () => 0 });
        m.track('photo_selected', { step: 'Editing', imageUri: 'file:///x.jpg' });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            name: 'photo_selected',
            props: { step: 'Editing' },
            sessionId: 's-1',
            anonId: 'anon-1',
            ts: '1970-01-01T00:00:00.000Z',
        });
    });

    it('sends nothing when disabled (participant opt-out)', () => {
        const { sink, events, errors } = collectSink();
        const m = new Monitor({ sinks: [sink], anonId: 'a', enabled: false });
        m.track('app_opened');
        m.captureError(new Error('boom'));
        expect(events).toHaveLength(0);
        expect(errors).toHaveLength(0);
        m.setEnabled(true);
        m.track('app_opened');
        expect(events).toHaveLength(1);
    });

    it('keeps working when a sink throws', () => {
        const { sink, events } = collectSink();
        const broken: Sink = {
            name: 'broken',
            handleEvent: () => {
                throw new Error('sink down');
            },
        };
        const m = new Monitor({ sinks: [broken, sink], anonId: 'a' });
        expect(() => m.track('app_opened')).not.toThrow();
        expect(events).toHaveLength(1);
    });
});
