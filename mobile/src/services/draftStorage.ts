import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { RoomDraft } from '../types/draft';

const IS_WEB = Platform.OS === 'web';
const DRAFT_JSON_KEY = 'nestdecor_room_draft_v1';

const BASE_DOC_DIR = !IS_WEB ? (FileSystem.documentDirectory ?? '') : '';
const DRAFTS_DIR = BASE_DOC_DIR ? `${BASE_DOC_DIR}drafts/` : '';
const DRAFT_JSON_URI = DRAFTS_DIR ? `${DRAFTS_DIR}draft.json` : '';

async function ensureDraftsDir(): Promise<string> {
  if (IS_WEB || !DRAFTS_DIR) return '';
  const info = await FileSystem.getInfoAsync(DRAFTS_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(DRAFTS_DIR, { intermediates: true });
  }
  return DRAFTS_DIR;
}

let pending = Promise.resolve();
export function saveDraftJson(draft: RoomDraft) {
  const next = pending
    .then(() => writeDraft(draft))
    .catch(() => {
      throw new Error('DRAFT_STORAGE');
    });
  pending = next.catch(() => {});
  return next;
}
async function writeDraft(draft: RoomDraft): Promise<void> {
  const payload = JSON.stringify(draft);
  if (IS_WEB) {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DRAFT_JSON_KEY, payload);
    }
    return;
  }
  await ensureDraftsDir();
  await FileSystem.writeAsStringAsync(DRAFT_JSON_URI, payload, {
    encoding: FileSystem.EncodingType.UTF8,
  });
}

export async function loadDraftWithCheck(): Promise<RoomDraft | null> {
  let raw: string | null = null;

  if (IS_WEB) {
    raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(DRAFT_JSON_KEY)
        : null;
  } else {
    const info = await FileSystem.getInfoAsync(DRAFT_JSON_URI);
    if (!info.exists) return null;
    raw = await FileSystem.readAsStringAsync(DRAFT_JSON_URI, {
      encoding: FileSystem.EncodingType.UTF8,
    });
  }

  if (!raw) return null;
  const draft = JSON.parse(raw) as RoomDraft;

  if (!IS_WEB && draft.imageUri) {
    const imgInfo = await FileSystem.getInfoAsync(draft.imageUri);
    if (!imgInfo.exists) {
      return {
        ...draft,
        imageUri: null,
        imageMissing: true,
        consentAccepted: false,
        consentTimestamp: null,
      };
    }
  }

  return { ...draft, imageMissing: !draft.imageUri && draft.imageMissing };
}

export async function copyImageToDrafts(
  sourceUri: string,
  previousUri?: string | null,
): Promise<string> {
  if (IS_WEB) {
    return sourceUri;
  }
  const dir = await ensureDraftsDir();
  if (previousUri && previousUri.startsWith(dir)) {
    await FileSystem.deleteAsync(previousUri, { idempotent: true }).catch(
      () => {},
    );
  }
  const extMatch = sourceUri.split('?')[0].match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const targetUri = `${dir}draft_${Date.now()}.${ext}`;
  await FileSystem.copyAsync({ from: sourceUri, to: targetUri });
  return targetUri;
}

export async function clearDraftAndImage(
  imageUri?: string | null,
): Promise<void> {
  if (IS_WEB) {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(DRAFT_JSON_KEY);
    }
    return;
  }
  if (imageUri) {
    await FileSystem.deleteAsync(imageUri, { idempotent: true }).catch(
      () => {},
    );
  }
  await FileSystem.deleteAsync(DRAFT_JSON_URI, { idempotent: true }).catch(
    () => {},
  );
}

export async function discardUnusedImage(uri: string) {
  if (!IS_WEB && DRAFTS_DIR && uri.startsWith(DRAFTS_DIR + 'draft_')) {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
