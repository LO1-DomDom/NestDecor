import type * as SentryTypes from '@sentry/react-native';
import { MonitoringConfig } from '../config';
import { EventProps, MonitoringEvent, Sink } from '../types';

let sentryModule: typeof SentryTypes | null = null;

/** Loaded lazily so unit tests and builds without a DSN never touch the native module. */
function loadSentry(): typeof SentryTypes | null {
    if (sentryModule) return sentryModule;
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        sentryModule = require('@sentry/react-native') as typeof SentryTypes;
    } catch {
        sentryModule = null;
    }
    return sentryModule;
}

/** Call once at startup, before the root component renders (see docs/MONITORING.md). */
let sentryInitialised = false;

export function initSentry(config: MonitoringConfig): boolean {
    if (!config.sentryDsn) return false;
    if (sentryInitialised) return true;
    const Sentry = loadSentry();
    if (!Sentry) return false;
    sentryInitialised = true;
    Sentry.init({
        dsn: config.sentryDsn,
        release: `nestdecor@${config.appVersion}`,
        // Anonymous testing: never attach IP, cookies or user data.
        sendDefaultPii: false,
        // Session tracking is what produces the crash-free session rate.
        enableAutoSessionTracking: true,
        // No tracing for now: keeps the free quota for crashes and errors.
        tracesSampleRate: 0,
    });
    return true;
}

/**
 * Use as `export default wrapRootComponent(App)`.
 * Wraps with Sentry.wrap (needed for crash/session and touch tracking) only when
 * a DSN is configured; otherwise returns the component untouched.
 */
export function wrapRootComponent<T>(component: T, config: MonitoringConfig): T {
    if (!config.sentryDsn) return component;
    const Sentry = loadSentry();
    if (!Sentry) return component;
    initSentry(config);
    // Sentry.wrap is typed for React components; the cast keeps this helper generic.
    return Sentry.wrap(component as never) as unknown as T;
}

export function createSentrySink(config: MonitoringConfig): Sink | null {
    if (!config.sentryDsn) return null;
    const Sentry = loadSentry();
    if (!Sentry) return null;
    return {
        name: 'sentry',
        handleEvent(event: MonitoringEvent) {
            Sentry.addBreadcrumb({
                category: 'nestdecor',
                message: event.name,
                data: event.props,
                level: 'info',
            });
            // Failed requests become Sentry issues, grouped by endpoint + status + code.
            if (event.name === 'api_request' && event.props.ok === false) {
                const endpoint = String(event.props.endpoint ?? 'unknown');
                const status = String(event.props.status ?? 'network');
                const code = String(event.props.error_code ?? 'NONE');
                Sentry.captureMessage('api_request_failed', {
                    level: 'warning',
                    tags: { endpoint, status, error_code: code },
                    fingerprint: ['api_request_failed', endpoint, status, code],
                });
            }
        },
        handleError(error: unknown, context: EventProps) {
            Sentry.captureException(error, { tags: context as Record<string, string> });
        },
        async flush() {
            await Sentry.flush();
        },
    };
}
