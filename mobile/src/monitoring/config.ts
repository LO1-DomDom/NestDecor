import { version } from '../../package.json';
export interface MonitoringConfig {
    sentryDsn: string | null;
    posthogKey: string | null;
    posthogHost: string;
    appVersion: string;
    /** Console logging of every event; on only in development builds. */
    debugConsole: boolean;
}

function readEnv(value: string | undefined): string | null {
    const trimmed = (value ?? '').trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function loadConfig(): MonitoringConfig {
    return {
        sentryDsn: readEnv(process.env.EXPO_PUBLIC_SENTRY_DSN),
        posthogKey: readEnv(process.env.EXPO_PUBLIC_POSTHOG_KEY),
        posthogHost:
            readEnv(process.env.EXPO_PUBLIC_POSTHOG_HOST) ?? 'https://us.i.posthog.com',
        appVersion: readEnv(process.env.EXPO_PUBLIC_APP_VERSION) ?? version,
        debugConsole: typeof __DEV__ !== 'undefined' ? __DEV__ : false,
    };
}
