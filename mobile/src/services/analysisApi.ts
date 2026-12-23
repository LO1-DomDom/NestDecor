import { uploadFields } from '../types/preferences';
import type { Result } from '../types/plan';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { RoomDraft } from '../types/draft';
import { track, withApiTelemetry } from '../monitoring';

const devHost = __DEV__
  ? Constants.expoConfig?.hostUri?.split(':')[0]
  : undefined;
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL?.trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/, '') ||
  (__DEV__ && Platform.OS === 'web'
    ? 'http://localhost:3000'
    : devHost && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(devHost)
      ? 'http://' + devHost + ':3000'
      : '');

export type RemoteJobStatus =
  'queued' | 'running' | 'succeeded' | 'rejected' | 'failed';

export interface JobRejection {
  code: 'NOT_A_ROOM' | 'TOO_DARK' | 'TOO_BLURRY';
  message: string;
}

export interface JobErrorInfo {
  code:
    | 'AI_TIMEOUT'
    | 'AI_RATE_LIMITED'
    | 'AI_INVALID_OUTPUT'
    | 'UPSTREAM_ERROR'
    | 'NO_SUITABLE_BUNDLE'
    | 'INVALID_IMAGE'
    | 'INVALID_PREFERENCES';
  message: string;
  retryable: boolean;
}

export interface JobStatusResponse {
  progress?: import('../types/plan').AnalysisProgress;
  elapsedMs?: number;
  jobId: string;
  status: RemoteJobStatus;
  clientState: 'Analyzing' | 'Succeeded' | 'Rejected' | 'Failed';
  attempt: number;
  stage:
    | 'queued'
    | 'analyzing'
    | 'searching'
    | 'evaluating'
    | 'optimizing'
    | 'validating'
    | 'done';
  pollAfterMs: number;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  result?: Result;
  rejection?: JobRejection;
  error?: JobErrorInfo;
  retryAfterMs?: number;
}

export interface UploadJobResponse {
  jobId: string;
  replayed: boolean;
  job: JobStatusResponse;
}

export class ApiRequestError extends Error {
  status: number;
  code?: string;
  retryAfterMs?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

function parseRetryAfterMs(
  headerValue: string | null | undefined,
): number | undefined {
  if (!headerValue) return undefined;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

async function uploadRoomJobRaw(
  draft: RoomDraft,
  opts?: { debugScenario?: string },
): Promise<UploadJobResponse> {
  if (!draft.imageUri || draft.imageMissing) {
    throw new Error('MISSING_IMAGE');
  }
  if (!draft.idempotencyKey) {
    throw new Error('MISSING_IDEMPOTENCY_KEY');
  }

  const cleanUri = draft.imageUri.split('?')[0];
  const extMatch = cleanUri.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const mimeType =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const parameters = uploadFields(draft);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Idempotency-Key': draft.idempotencyKey,
    'X-Device-Id': draft.deviceId || 'anonymous',
  };
  if (opts?.debugScenario) {
    headers['X-Debug-Scenario'] = opts.debugScenario;
  }

  let status: number;
  let rawBody = '';

  let retryAfterMs: number | undefined;
  let replayed = false;

  if (Platform.OS === 'web') {
    const fileRes = await fetch(draft.imageUri);
    const blob = await fileRes.blob();

    const fileName = `photo.${ext === 'webp' ? 'webp' : ext === 'png' ? 'png' : 'jpg'}`;

    const formData = new FormData();
    formData.append('photo', blob, fileName);
    for (const [k, v] of Object.entries(parameters)) {
      formData.append(k, v);
    }

    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/analysis-jobs`,
      {
        method: 'POST',
        headers,
        body: formData,
      },
      60000,
    );

    status = res.status;
    rawBody = await res.text();
    retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));
    replayed =
      status === 200 || res.headers.get('Idempotent-Replayed') === 'true';
  } else {
    const uploadResult = await FileSystem.uploadAsync(
      `${API_BASE_URL}/api/analysis-jobs`,
      draft.imageUri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: 'photo',
        mimeType,
        headers,
        parameters,
      },
    );

    status = uploadResult.status;
    rawBody = uploadResult.body;

    retryAfterMs = parseRetryAfterMs(
      getHeaderCaseInsensitive(uploadResult.headers, 'Retry-After'),
    );
    replayed =
      status === 200 ||
      getHeaderCaseInsensitive(uploadResult.headers, 'Idempotent-Replayed') ===
        'true';
  }

  const job = parseJob(rawBody, status, retryAfterMs);
  return { jobId: job.jobId, replayed, job };
}

function parseJob(
  body: string,
  status: number,
  retryAfterMs?: number,
  expectedId?: string,
): JobStatusResponse {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    data = null;
  }
  if (status < 200 || status >= 300) {
    throw new ApiRequestError(
      data?.error?.message || `Máy chủ trả lỗi ${status}.`,
      status,
      data?.error?.code,
      retryAfterMs,
    );
  }
  if (
    !data ||
    typeof data.jobId !== 'string' ||
    !data.jobId ||
    (expectedId && expectedId !== data.jobId) ||
    !['queued', 'running', 'succeeded', 'failed', 'rejected'].includes(
      data.status,
    ) ||
    (data.status === 'succeeded' && !data.result)
  ) {
    throw new ApiRequestError(
      'Phản hồi phân tích không hợp lệ.',
      502,
      'INVALID_RESPONSE',
      retryAfterMs,
    );
  }
  return { ...data, retryAfterMs };
}

async function requestJob(
  jobId: string,
  deviceId: string,
  method: 'GET' | 'POST',
  timeoutMs: number,
  debugScenario?: string,
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Device-Id': deviceId,
  };
  if (debugScenario) headers['X-Debug-Scenario'] = debugScenario;
  const suffix = method === 'POST' ? '/retry' : '';
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/api/analysis-jobs/${encodeURIComponent(jobId)}${suffix}`,
    { method, headers },
    timeoutMs,
  );
  const retryAfter = parseRetryAfterMs(res.headers.get('Retry-After'));
  return {
    job: parseJob(await res.text(), res.status, retryAfter, jobId),
    httpStatus: res.status,
  };
}

export function uploadRoomJob(
  draft: RoomDraft,
  opts?: { debugScenario?: string },
): Promise<UploadJobResponse> {
  return withApiTelemetry(
    track,
    {
      method: 'POST',
      path: '/api/analysis-jobs',
      scenario: opts?.debugScenario,
    },
    () => uploadRoomJobRaw(draft, opts),
    (r) => ({ status: r.replayed ? 200 : 202, replayed: r.replayed }),
  );
}
export function fetchJobStatus(
  jobId: string,
  deviceId = 'anonymous',
  timeoutMs = 30000,
): Promise<JobStatusResponse> {
  return withApiTelemetry(
    track,
    { method: 'GET', path: '/api/analysis-jobs/:id' },
    () => requestJob(jobId, deviceId, 'GET', timeoutMs).then((r) => r.job),
  );
}
export async function retryAnalysisJob(
  jobId: string,
  deviceId = 'anonymous',
  debugScenario?: string,
  timeoutMs = 30000,
): Promise<JobStatusResponse> {
  const result = await withApiTelemetry(
    track,
    {
      method: 'POST',
      path: '/api/analysis-jobs/:id/retry',
      scenario: debugScenario,
    },
    () => requestJob(jobId, deviceId, 'POST', timeoutMs, debugScenario),
    (r) => ({ status: r.httpStatus }),
  );
  return result.job;
}
