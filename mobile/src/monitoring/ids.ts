import AsyncStorage from '@react-native-async-storage/async-storage';

const ANON_ID_KEY = '@nestdecor/monitoring_anon_id_v1';

/** RFC4122-ish random id. No device identifier, so it cannot be traced to a person. */
export function randomId(): string {
    const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
    return `${hex()}${hex()}-${hex()}-${hex()}-${hex()}-${hex()}${hex()}${hex()}`;
}

export async function getOrCreateAnonId(): Promise<string> {
    try {
        const existing = await AsyncStorage.getItem(ANON_ID_KEY);
        if (existing) return existing;
        const created = randomId();
        await AsyncStorage.setItem(ANON_ID_KEY, created);
        return created;
    } catch {
        // Storage failure must never break the app; fall back to a per-launch id.
        return randomId();
    }
}

/** Deleting this id resets the install to a fresh anonymous participant. */
export async function resetAnonId(): Promise<void> {
    try {
        await AsyncStorage.removeItem(ANON_ID_KEY);
    } catch {
        /* ignore */
    }
}
