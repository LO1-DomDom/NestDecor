import { Directory, File, Paths } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RoomDraft } from '../types/draft';

const DRAFT_STORAGE_KEY = '@nestdecor/room_draft_v1';
const draftsDir = new Directory(Paths.document, 'drafts');

function ensureDraftsDir(): void {
    if (!draftsDir.exists) {
        draftsDir.create({ intermediates: true });
    }
}

const draftsDirPrefix = draftsDir.uri.endsWith('/')
    ? draftsDir.uri
    : `${draftsDir.uri}/`;

function isManagedDraftImage(uri: string | null | undefined): uri is string {
    return Boolean(uri && uri.startsWith(draftsDirPrefix));
}

function deleteFileIfExists(uri: string): void {
    try {
        const file = new File(uri);
        if (file.exists) {
            file.delete();
        }
    } catch (err) {
        console.warn('[DraftStorage] Failed to delete file:', err);
    }
}

export async function copyImageToDrafts(
    sourceUri: string,
    previousDraftImageUri?: string | null
): Promise<string> {
    ensureDraftsDir();

    const cleanUri = sourceUri.split('?')[0];
    const extMatch = cleanUri.match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
    const targetFile = new File(draftsDir, `room_${Date.now()}.${ext}`);

    await new File(sourceUri).copy(targetFile);

    if (isManagedDraftImage(previousDraftImageUri) && previousDraftImageUri !== targetFile.uri) {
        deleteFileIfExists(previousDraftImageUri);
    }

    return targetFile.uri;
}

export async function saveDraftJson(draft: RoomDraft): Promise<RoomDraft> {
    const nextDraft: RoomDraft = {
        ...draft,
        updatedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(nextDraft));
    return nextDraft;
}

export async function loadDraftWithCheck(): Promise<RoomDraft | null> {
    const raw = await AsyncStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;

    const draft = JSON.parse(raw) as RoomDraft;

    if (draft.imageUri) {
        const imageFile = new File(draft.imageUri);
        if (!imageFile.exists) {
            const recovered: RoomDraft = {
                ...draft,
                imageUri: null,
                imageMissing: true,
                consentAccepted: false,
                consentTimestamp: null,
                step: draft.jobId ? draft.step : 'Editing',
                updatedAt: new Date().toISOString(),
            };
            await AsyncStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(recovered));
            return recovered;
        }
    }

    return {
        ...draft,
        imageMissing: false,
    };
}

export async function clearDraftAndImage(imageUri?: string | null): Promise<void> {
    if (isManagedDraftImage(imageUri)) {
        deleteFileIfExists(imageUri);
    }
    await AsyncStorage.removeItem(DRAFT_STORAGE_KEY);
}