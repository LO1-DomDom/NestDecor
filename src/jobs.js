const { createHash, randomUUID } = require('node:crypto');

const STATUS_TO_CLIENT = { queued: 'Analyzing', running: 'Analyzing', succeeded: 'Succeeded', rejected: 'Rejected', failed: 'Failed' };
const JOB_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_JOBS = 2000;
const CREATE_WINDOW_MS = 10 * 60 * 1000;
const POLL_MS = 2000;

const LABELS = [
  'Giường', 'Bàn làm việc', 'Ghế', 'Tủ quần áo', 'Kệ',
  'Đèn trần', 'Rèm', 'Gương', 'Thảm', 'Bàn phụ',
];

const SCENARIOS = {
  ok: {},
  slow: { delayFactor: 5 },
  ai_timeout: { fail: { code: 'AI_TIMEOUT', message: 'The AI service took too long to answer.', retryable: true }, delayFactor: 3 },
  ai_rate_limited: { fail: { code: 'AI_RATE_LIMITED', message: 'The AI service is busy. Please try again in a moment.', retryable: true } },
  ai_invalid_output: { fail: { code: 'AI_INVALID_OUTPUT', message: 'The AI answer could not be understood.', retryable: true } },
  upstream_error: { fail: { code: 'UPSTREAM_ERROR', message: 'The AI service returned an error.', retryable: true } },
  rejected_dark: { reject: { code: 'TOO_DARK', message: 'The photo is too dark to see the room. Retake it with the lights on.' } },
  rejected_blurry: { reject: { code: 'TOO_BLURRY', message: 'The photo is too blurry. Hold the phone steady and retake it.' } },
  rejected_not_room: { reject: { code: 'NOT_A_ROOM', message: 'This photo does not show a room. Choose a photo of your empty room.' } },
};
const TRANSPORT_SCENARIOS = { http_429: 429, http_503: 503, http_504: 504 };

const sha = buf => createHash('sha256').update(buf).digest('hex');
const jobError = (status, code, message, retryAfterSec) =>
  Object.assign(new Error(message), { status, code, retryAfterSec });

function buildResult(photoHash, fields = {}) {
  const n = 3 + (parseInt(photoHash.slice(8, 12), 16) % 3);
  const detectedObjects = [];
  for (let i = 0; i < n; i++) {
    const label = LABELS[(parseInt(photoHash.slice(i * 2, i * 2 + 2), 16) + i * 3) % LABELS.length];
    if (detectedObjects.some(o => o.label === label)) continue;
    detectedObjects.push({ id: `o${detectedObjects.length + 1}`, label });
  }
  const confirmed = fields.context?.detectedObjects;
  const observed = Array.isArray(confirmed) ? confirmed : detectedObjects;
  const labels = [...new Set([...(fields.replaceItems || []), ...LABELS])]
    .filter(label => !(fields.keepItems || []).includes(label) && !(fields.excludeItems || []).includes(label))
    .slice(0, fields.maxItems);
  return {
    detectedObjects: observed,
    ...(fields.phase === 'needs' ? {
      design: 'Phương án giả lập để kiểm thử.',
      needs: labels.map((label, i) => ({
        id: 'mock_' + i, label, searchQuery: label,
        priority: (fields.replaceItems || []).includes(label) ? 'required' : 'optional',
        action: (fields.replaceItems || []).includes(label) ? 'replace' : 'add',
      })),
    } : {}),
    disclaimer: 'Detected objects and placements are suggestions from an AI model, not measurements.',
    source: 'mock',
  };
}

function createJobs(opts = {}) {
  const baseDelayMs = opts.delayMs ?? Number(process.env.MOCK_AI_DELAY_MS ?? 4000);
  const mode = opts.mode || process.env.PROVIDER_MODE || 'mock';
  if (!['mock','live'].includes(mode)) throw Error('Invalid PROVIDER_MODE');
  const now = opts.now || Date.now;
  const live = mode === 'live' ? require('./liveAnalysis').createLiveAnalysis(now) : null;
  const debugEnabled = !live && (opts.debugScenarios ?? (process.env.ENABLE_DEBUG_SCENARIOS !== 'false'));
  const jobs = new Map();
  const keys = new Map();
  const created = new Map();
  const maxPerWindow = opts.maxCreatesPer10Min ?? Number(process.env.MAX_JOBS_PER_10_MIN ?? 10);
  if (!Number.isSafeInteger(maxPerWindow) || maxPerWindow < 1) throw new Error('Invalid MAX_JOBS_PER_10_MIN');
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) throw new Error('Invalid MOCK_AI_DELAY_MS');

  function sweep() {
    const t = now();
    for (const [id, job] of jobs) if (t > job.expiresAtMs) jobs.delete(id);
    for (const [key, entry] of keys) if (!jobs.has(entry.jobId)) keys.delete(key);
    for (const [deviceId, times] of created) {
      const recent = times.filter(time => t - time < CREATE_WINDOW_MS);
      if (recent.length) created.set(deviceId, recent);
      else created.delete(deviceId);
    }
  }

  function checkThrottle(deviceId) {
    const t = now();
    const recent = (created.get(deviceId) || []).filter(time => t - time < CREATE_WINDOW_MS);
    if (recent.length >= maxPerWindow) {
      const wait = Math.max(1, Math.ceil((recent[0] + CREATE_WINDOW_MS - t) / 1000));
      throw jobError(429, 'TOO_MANY_JOBS', `Too many analyses started. Try again in ${wait} seconds.`, wait);
    }
    return recent;
  }

  function recordStart(deviceId, recent) {
    created.set(deviceId, [...recent, now()]);
  }

  function plan(job, scenarioName) {
    const sc = Object.hasOwn(SCENARIOS, scenarioName) ? SCENARIOS[scenarioName] : SCENARIOS.ok;
    const delay = baseDelayMs * (sc.delayFactor || 1);
    job.startAtMs = job.attemptStartedMs + Math.min(300, baseDelayMs / 4);
    job.finishAtMs = job.attemptStartedMs + delay;
    job.outcome = sc.reject ? { kind: 'rejected', ...sc.reject } : sc.fail ? { kind: 'failed', ...sc.fail } : { kind: 'succeeded' };
  }

  function view(job) {
    const t = now();
    let status = 'queued';
    if (t >= job.finishAtMs) status = job.outcome.kind;
    else if (t >= job.startAtMs) status = 'running';
    const terminal = status !== 'queued' && status !== 'running';
    const stage = terminal ? 'done' : live ? job.liveStage : status === 'queued' ? 'queued'
      : t - job.startAtMs < (job.finishAtMs - job.startAtMs) * 0.7 ? 'analyzing' : 'validating';
    const out = {
      jobId: job.id, status, clientState: STATUS_TO_CLIENT[status], attempt: job.attempt,
      stage, pollAfterMs: terminal ? 0 : POLL_MS,
      createdAt: new Date(job.createdAtMs).toISOString(), updatedAt: new Date(terminal ? job.finishAtMs : Math.min(t, job.finishAtMs)).toISOString(),
      expiresAt: new Date(job.expiresAtMs).toISOString(),
    };
    if (!terminal) {
      out.elapsedMs = Math.max(0, t - job.attemptStartedMs);
      if (live && job.progress) out.progress = job.progress;
    }
    if (status === 'succeeded') out.result = job.result;
    if (status === 'rejected') out.rejection = { code: job.outcome.code, message: job.outcome.message };
    if (status === 'failed') out.error = { code: job.outcome.code, message: job.outcome.message, retryable: job.outcome.retryable };
    return out;
  }

  return {
    view, nowMs: now,
    scenarioFrom(headerValue) {
      if (!debugEnabled || !headerValue) return { name: 'ok' };
      if (Object.hasOwn(TRANSPORT_SCENARIOS, headerValue)) return { name: headerValue, httpStatus: TRANSPORT_SCENARIOS[headerValue] };
      return { name: Object.hasOwn(SCENARIOS, headerValue) ? headerValue : 'ok' };
    },

    create({ deviceId, idempotencyKey, photo, fields, scenario }) {
      sweep();
      const photoHash = sha(photo);
      const fingerprint = sha(Buffer.from(JSON.stringify({ photoHash, fields })));
      const mapKey = `${deviceId}\u0000${idempotencyKey}`;
      const existing = keys.get(mapKey);
      if (existing) {
        if (existing.fingerprint !== fingerprint)
          throw jobError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request. Use a new key for a new photo or new requirements.');
        return { job: jobs.get(existing.jobId), replayed: true };
      }
      if (jobs.size >= MAX_JOBS)
        throw jobError(429, 'TOO_MANY_JOBS', 'Busy. Try again later.', 60);
      const recent = checkThrottle(deviceId);
      const t = now();
      const job = {
        id: randomUUID(), deviceId, attempt: 1, createdAtMs: t, attemptStartedMs: t,
        expiresAtMs: t + JOB_TTL_MS, requirements: fields, result: live ? undefined : buildResult(photoHash, fields),
      };
      if (live) live(job, photo); else plan(job, scenario);
      recordStart(deviceId, recent);
      jobs.set(job.id, job);
      keys.set(mapKey, { jobId: job.id, fingerprint });
      return { job, replayed: false };
    },
    get(deviceId, jobId) {
      const j = jobs.get(jobId);
      return j && j.deviceId === deviceId && now() <= j.expiresAtMs ? j : null;
    },

    retry(job, scenario) {
      const v = view(job);
      if (v.status === 'queued' || v.status === 'running' || v.status === 'succeeded') return { job, changed: false };
      if (v.status === 'rejected' || !job.outcome.retryable)
        throw jobError(409, 'JOB_NOT_RETRYABLE', v.status === 'rejected'
          ? 'A rejected photo cannot be retried. Replace the photo and start a new analysis.'
          : 'This failure is not retryable.');
      const recent = live ? checkThrottle(job.deviceId) : null;
      const t = now();
      const attemptState = { attempt: job.attempt + 1, attemptStartedMs: t, expiresAtMs: t + JOB_TTL_MS };
      if (live) {
        live(job, undefined, attemptState);
        recordStart(job.deviceId, recent);
      } else {
        Object.assign(job, attemptState);
        plan(job, scenario);
      }
      return { job, changed: true };
    },
    size() { sweep(); return jobs.size; },
  };
}

module.exports = { createJobs };
