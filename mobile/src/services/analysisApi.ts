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
  (Platform.OS === 'web'
    ? 'http://localhost:3000'
    : devHost && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(devHost)
      ? 'http://' + devHost + ':3000'
      : '');

export type RemoteJobStatus =
  'queued' | 'running' | 'succeeded' | 'rejected' | 'failed';

export interface HealthResponse {
  status: string;
  bootId: string;
  uptimeSeconds?: number;
  analysisJobs?: number;
}

export interface JobRejection {
  code: 'NOT_A_ROOM' | 'TOO_DARK' | 'TOO_BLURRY' | string;
  message: string;
}

export interface JobErrorInfo {
  code:
    | 'AI_TIMEOUT'
    | 'AI_RATE_LIMITED'
    | 'AI_INVALID_OUTPUT'
    | 'UPSTREAM_ERROR'
    | string;
  message: string;
  retryable: boolean;
}

export interface JobStatusResponse {
  progress?: import('../types/plan').AnalysisProgress;
  elapsedMs?: number;
  jobId: string;
  roomId?: string;
  status: RemoteJobStatus;
  clientState: 'Analyzing' | 'Succeeded' | 'Rejected' | 'Failed';
  attempt: number;
  stage: 'queued' | 'analyzing' | 'validating' | 'done' | string;
  pollAfterMs: number;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  result?: Record<string, unknown>;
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
  if (!Number.isNaN(seconds) && seconds >= 0) {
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

function toCsvByAction(
  keepReplaceAdd: Record<string, 'keep' | 'replace' | 'add'>,
  action: 'keep' | 'replace' | 'add',
): string {
  return Object.entries(keepReplaceAdd)
    .filter(([, v]) => v === action)
    .map(([k]) => k.trim())
    .filter(Boolean)
    .join(',');
}

function normalizeStyle(style: string): string {
  const s = (style || 'auto').trim().toLowerCase();
  if (
    s === 'minimalism' ||
    s === 'scandinavian' ||
    s === 'vintage' ||
    s === 'auto'
  ) {
    return s;
  }
  return 'auto';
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

async function fetchHealthRaw(timeoutMs = 70000): Promise<HealthResponse> {
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/health`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    timeoutMs,
  );
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiRequestError(
      `Health failed with ${res.status}`,
      res.status,
      'HEALTH_FAILED',
      parseRetryAfterMs(res.headers.get('Retry-After')),
    );
  }
  return {
    status: String(data.status ?? 'ok'),
    bootId: String(data.bootId ?? ''),
    uptimeSeconds:
      typeof data.uptimeSeconds === 'number' ? data.uptimeSeconds : undefined,
    analysisJobs:
      typeof data.analysisJobs === 'number' ? data.analysisJobs : undefined,
  };
}

async function uploadRoomJobRaw(
  draft: RoomDraft,
  opts?: { debugScenario?: string },
): Promise<UploadJobResponse> {
  if (!draft.consentAccepted || !draft.consentTimestamp) {
    throw new Error('CONSENT_REQUIRED');
  }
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

  const parameters: Record<string, string> = {
    consentAcceptedAt: draft.consentTimestamp,
    budgetVnd: String(draft.budget ?? 3000000),
    minItems: String(draft.minItems ?? 1),
    maxItems: String(draft.maxItems ?? 6),
    style: normalizeStyle(draft.style),
    prompt: (draft.prompt || '').slice(0, 500),
  };

  const keepItems = toCsvByAction(draft.keepReplaceAdd, 'keep').slice(0, 300);
  const replaceItems = toCsvByAction(draft.keepReplaceAdd, 'replace').slice(
    0,
    300,
  );
  const addItems = toCsvByAction(draft.keepReplaceAdd, 'add').slice(0, 300);
  if (draft.excluded?.length)
    parameters.excludeItems = draft.excluded.join(',');
  if (keepItems) parameters.keepItems = keepItems;
  if (replaceItems) parameters.replaceItems = replaceItems;
  if (addItems) parameters.addItems = addItems;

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

    const webHeaders: Record<string, string> = { ...headers };
    delete webHeaders['Content-Type'];

    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/analysis-jobs`,
      {
        method: 'POST',
        headers: webHeaders,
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

  const data = (() => {
    try {
      return JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  })();

  if (status < 200 || status >= 300) {
    const errObj = (data.error || {}) as Record<string, unknown>;
    const code = typeof errObj.code === 'string' ? errObj.code : undefined;
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Upload failed with status ${status}`;
    throw new ApiRequestError(message, status, code, retryAfterMs);
  }

  const job = data as unknown as JobStatusResponse;
  if (!job.jobId) {
    throw new Error('INVALID_JOB_RESPONSE_MISSING_JOB_ID');
  }

  return { jobId: job.jobId, replayed, job: { ...job, retryAfterMs } };
}

async function fetchJobStatusRaw(
  jobId: string,
  deviceId = 'anonymous',
  timeoutMs = 30000,
): Promise<JobStatusResponse> {
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/api/analysis-jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Device-Id': deviceId,
      },
    },
    timeoutMs,
  );

  const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    const errObj = (data.error || {}) as Record<string, unknown>;
    const code = typeof errObj.code === 'string' ? errObj.code : undefined;
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Poll failed with status ${res.status}`;
    throw new ApiRequestError(message, res.status, code, retryAfterMs);
  }

  const job = data as unknown as JobStatusResponse;
  return { ...job, jobId: job.jobId || jobId, retryAfterMs };
}

async function retryAnalysisJobRaw(
  jobId: string,
  deviceId = 'anonymous',
  debugScenario?: string,
  timeoutMs = 30000,
): Promise<{ job: JobStatusResponse; httpStatus: number }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Device-Id': deviceId,
  };
  if (debugScenario) {
    headers['X-Debug-Scenario'] = debugScenario;
  }

  const res = await fetchWithTimeout(
    `${API_BASE_URL}/api/analysis-jobs/${encodeURIComponent(jobId)}/retry`,
    { method: 'POST', headers },
    timeoutMs,
  );

  const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    const errObj = (data.error || {}) as Record<string, unknown>;
    const code = typeof errObj.code === 'string' ? errObj.code : undefined;
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Retry failed with status ${res.status}`;
    throw new ApiRequestError(message, res.status, code, retryAfterMs);
  }

  const job = data as unknown as JobStatusResponse;
  return { job: { ...job, jobId: job.jobId || jobId, retryAfterMs }, httpStatus: res.status };
}

// Keep the public API identical to the tested local version.
export function fetchHealth(timeoutMs = 70000): Promise<HealthResponse> {
  return withApiTelemetry(track, { method: 'GET', path: '/health' },
    () => fetchHealthRaw(timeoutMs));
}
export function uploadRoomJob(draft: RoomDraft, opts?: { debugScenario?: string }): Promise<UploadJobResponse> {
  return withApiTelemetry(track, { method: 'POST', path: '/api/analysis-jobs', scenario: opts?.debugScenario },
    () => uploadRoomJobRaw(draft, opts),
    r => ({ status: r.replayed ? 200 : 202, replayed: r.replayed }));
}
export function fetchJobStatus(jobId: string, deviceId = 'anonymous', timeoutMs = 30000): Promise<JobStatusResponse> {
  return withApiTelemetry(track, { method: 'GET', path: '/api/analysis-jobs/:id' },
    () => fetchJobStatusRaw(jobId, deviceId, timeoutMs));
}
export async function retryAnalysisJob(jobId: string, deviceId = 'anonymous', debugScenario?: string, timeoutMs = 30000): Promise<JobStatusResponse> {
  const result = await withApiTelemetry(track, { method: 'POST', path: '/api/analysis-jobs/:id/retry', scenario: debugScenario },
    () => retryAnalysisJobRaw(jobId, deviceId, debugScenario, timeoutMs),
    r => ({ status: r.httpStatus }));
  return result.job;
}
