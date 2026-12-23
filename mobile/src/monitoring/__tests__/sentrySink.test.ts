import { createSentrySink, initSentry, wrapRootComponent } from '../sinks/sentrySink';
import { MonitoringConfig } from '../config';
import { MonitoringEvent } from '../types';

const mockSentry = {
    init: jest.fn(),
    addBreadcrumb: jest.fn(),
    captureMessage: jest.fn(),
    captureException: jest.fn(),
    flush: jest.fn().mockResolvedValue(true),
    wrap: jest.fn((c: unknown) => c),
};
jest.mock('@sentry/react-native', () => mockSentry, { virtual: true });


const config = (dsn: string | null): MonitoringConfig => ({
    sentryDsn: dsn,
    posthogKey: null,
    posthogHost: 'https://us.i.posthog.com',
    appVersion: '1.2.3',
    debugConsole: false,
});

const ev = (name: MonitoringEvent['name'], props = {}): MonitoringEvent => ({
    name,
    props,
    ts: '2026-12-20T00:00:00.000Z',
    sessionId: 's',
    anonId: 'a',
});

describe('Sentry integration', () => {
    beforeEach(() => jest.clearAllMocks());

    it('is off when no DSN is configured', () => {
        expect(createSentrySink(config(null))).toBeNull();
        const App = () => null;
        expect(wrapRootComponent(App, config(null))).toBe(App);
        expect(mockSentry.init).not.toHaveBeenCalled();
    });

    it('initialises once, without PII, with session tracking', () => {
        expect(initSentry(config('https://k@o0.ingest.sentry.io/1'))).toBe(true);
        initSentry(config('https://k@o0.ingest.sentry.io/1'));
        expect(mockSentry.init).toHaveBeenCalledTimes(1);
        expect(mockSentry.init.mock.calls[0][0]).toMatchObject({
            sendDefaultPii: false,
            enableAutoSessionTracking: true,
            release: 'nestdecor@1.2.3',
        });
    });

    it('turns failed API requests into grouped warnings and everything else into breadcrumbs', () => {
        const sink = createSentrySink(config('https://k@o0.ingest.sentry.io/1'))!;
        sink.handleEvent(ev('api_request', { ok: true, status: 202, endpoint: '/api/analysis-jobs' }));
        expect(mockSentry.captureMessage).not.toHaveBeenCalled();
        expect(mockSentry.addBreadcrumb).toHaveBeenCalledTimes(1);

        sink.handleEvent(
            ev('api_request', { ok: false, status: 504, endpoint: '/api/analysis-jobs', error_code: 'GATEWAY_TIMEOUT' })
        );
        expect(mockSentry.captureMessage).toHaveBeenCalledWith('api_request_failed', {
            level: 'warning',
            tags: { endpoint: '/api/analysis-jobs', status: '504', error_code: 'GATEWAY_TIMEOUT' },
            fingerprint: ['api_request_failed', '/api/analysis-jobs', '504', 'GATEWAY_TIMEOUT'],
        });
    });

    it('forwards captured errors', () => {
        const sink = createSentrySink(config('https://k@o0.ingest.sentry.io/1'))!;
        const err = new Error('boom');
        sink.handleError!(err, { step: 'Analyzing' });
        expect(mockSentry.captureException).toHaveBeenCalledWith(err, { tags: { step: 'Analyzing' } });
    });
});
