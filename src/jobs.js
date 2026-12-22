// Analysis jobs: the asynchronous "photo + requirements -> AI room analysis" contract.
//
// Mock uses a deterministic clock. Live runs the provider pipeline once per attempt.
const crypto = require('crypto');
const { randomUUID } = require('crypto');

const STATUS_TO_CLIENT = { queued: 'Analyzing', running: 'Analyzing', succeeded: 'Succeeded', rejected: 'Rejected', failed: 'Failed' };
const JOB_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_JOBS = 2000;

const STYLES = ['minimalism', 'scandinavian', 'vintage'];
const LABELS = [
  ['bed', 'Bed'], ['desk', 'Desk'], ['chair', 'Chair'], ['wardrobe', 'Wardrobe'], ['shelf', 'Shelf'],
  ['lamp', 'Ceiling lamp'], ['curtain', 'Curtain'], ['mirror', 'Mirror'], ['rug', 'Rug'], ['table', 'Side table'],
];
const PALETTES = [['#F1ECE4', '#C9B79C', '#6B7F6A'], ['#FFFFFF', '#D9D2C5', '#3E5C76'], ['#E8DCC8', '#8C5E3C', '#2F3E34']];

// Debug scenarios let testers force each failure on demand (T5, T8, T9 in the interruption test plan).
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
const TRANSPORT_SCENARIOS = { http_429: 429, http_503: 503, http_504: 504 }; // fail the POST itself, before a job exists

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function pickBy(hash, list, offset = 0) { return list[(parseInt(hash.slice(offset, offset + 4), 16)) % list.length]; }

function buildResult(photoHash, requirements) {
  const style = requirements.style && requirements.style !== 'auto' ? requirements.style : pickBy(photoHash, STYLES);
  const n = 3 + (parseInt(photoHash.slice(8, 12), 16) % 3); // 3..5 objects
  const detectedObjects = [];
  for (let i = 0; i < n; i++) {
    const [category, label] = LABELS[(parseInt(photoHash.slice(i * 2, i * 2 + 2), 16) + i * 3) % LABELS.length];
    if (detectedObjects.some(o => o.category === category)) continue;
    detectedObjects.push({ id: `o${detectedObjects.length + 1}`, label, category, confidence: Math.round((0.72 + (parseInt(photoHash.slice(20 + i, 22 + i), 16) % 25) / 100) * 100) / 100 });
  }
  return {
    style,
    lightLevel: pickBy(photoHash, ['dim', 'normal', 'bright'], 12),
    palette: pickBy(photoHash, PALETTES, 16),
    detectedObjects,
    quality: { brightness: 0.62, sharpness: 0.81 },
    disclaimer: 'Detected objects and placements are suggestions from an AI model, not measurements.',
    source: 'mock',
  };
}

function createJobs(opts = {}) {
  const baseDelayMs = opts.delayMs ?? Number(process.env.MOCK_AI_DELAY_MS ?? 4000);
  const mode = opts.mode || process.env.PROVIDER_MODE || 'mock';
  if (!['mock','live','demo'].includes(mode)) throw Error('Invalid PROVIDER_MODE');
  const live = mode === 'live' ? require('./liveAnalysis').createLiveAnalysis() : null;
  const debugEnabled = !live && (opts.debugScenarios ?? (process.env.ENABLE_DEBUG_SCENARIOS !== 'false'));
  const now = opts.now || Date.now;
  const jobs = new Map();       // jobId -> job
  const keys = new Map();       // `${deviceId}\u0000${key}` -> { jobId, fingerprint }
  const created = new Map();    // deviceId -> [timestamps] for creation throttling
  const maxPerWindow = opts.maxCreatesPer10Min ?? Number(process.env.MAX_JOBS_PER_10_MIN ?? 10);

  function sweep() {
    const t = now();
    for (const [id, j] of jobs) if (t > j.expiresAtMs) jobs.delete(id);
    while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value);
    for (const [k, v] of keys) if (!jobs.has(v.jobId)) keys.delete(k);
  }

  function throttle(deviceId) {
    const t = now();
    const recent = (created.get(deviceId) || []).filter(x => t - x < 10 * 60 * 1000);
    if (recent.length >= maxPerWindow) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + 10 * 60 * 1000 - t) / 1000));
      return retryAfterSec;
    }
    recent.push(t); created.set(deviceId, recent);
    return 0;
  }

  function plan(job, scenarioName) {
    const sc = SCENARIOS[scenarioName] || SCENARIOS.ok;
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
    const terminal = !['queued', 'running'].includes(status);
    const out = {
      jobId: job.id, status, clientState: STATUS_TO_CLIENT[status], attempt: job.attempt,
      stage: live ? (terminal ? 'done' : job.liveStage) : status === 'queued' ? 'queued' : status === 'running' ? (t - job.startAtMs < (job.finishAtMs - job.startAtMs) * 0.7 ? 'analyzing' : 'validating') : 'done',
      pollAfterMs: terminal ? 0 : 2000,
      createdAt: new Date(job.createdAtMs).toISOString(), updatedAt: new Date(terminal ? job.finishAtMs : Math.min(t, job.finishAtMs)).toISOString(),
      expiresAt: new Date(job.expiresAtMs).toISOString(),
    };
    if (!terminal) {
      out.elapsedMs = Math.max(0, t - job.attemptStartedMs);
      if (live && job.progress) out.progress = job.progress;
    }
    if (job.roomId) out.roomId = job.roomId;
    if (status === 'succeeded') out.result = job.result;
    if (status === 'rejected') out.rejection = { code: job.outcome.code, message: job.outcome.message };
    if (status === 'failed') out.error = { code: job.outcome.code, message: job.outcome.message, retryable: job.outcome.retryable };
    return out;
  }

  return {
    debugEnabled, view, sweep, nowMs: () => now(),
    scenarioFrom(headerValue) {
      if (!debugEnabled || !headerValue) return { name: 'ok' };
      if (TRANSPORT_SCENARIOS[headerValue]) return { name: headerValue, httpStatus: TRANSPORT_SCENARIOS[headerValue] };
      return { name: SCENARIOS[headerValue] ? headerValue : 'ok' };
    },
    /** Returns { job, replayed } or throws { status, code, message, retryAfterSec? }. */
    create({ deviceId, idempotencyKey, photo, fields, scenario }) {
      sweep();
      const photoHash = sha(photo);
      const fingerprint = sha(Buffer.from(JSON.stringify({ photoHash, fields })));
      const mapKey = `${deviceId}\u0000${idempotencyKey}`;
      const existing = keys.get(mapKey);
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          const e = new Error('This Idempotency-Key was already used with a different request. Use a new key for a new photo or new requirements.');
          e.status = 422; e.code = 'IDEMPOTENCY_KEY_REUSED'; throw e;
        }
        return { job: jobs.get(existing.jobId), replayed: true };
      }
      const wait = throttle(deviceId);
      if (wait) {
        const e = new Error(`Too many analyses started. Try again in ${wait} seconds.`);
        e.status = 429; e.code = 'TOO_MANY_JOBS'; e.retryAfterSec = wait; throw e;
      }
      const t = now();
      const job = {
        id: randomUUID(), deviceId, roomId: fields.roomId, attempt: 1, createdAtMs: t, attemptStartedMs: t,
        expiresAtMs: t + JOB_TTL_MS, photoHash, requirements: fields, result: live ? undefined : buildResult(photoHash, fields),
      };
      if (live) live(job, photo); else plan(job, scenario);
      jobs.set(job.id, job); keys.set(mapKey, { jobId: job.id, fingerprint });
      return { job, replayed: false };
    },
    get(deviceId, jobId) {
      const j = jobs.get(jobId);
      return j && j.deviceId === deviceId && now() <= j.expiresAtMs ? j : null;
    },
    /** failed + retryable -> a new attempt on the same job, reusing the stored photo hash and requirements. */
    retry(job, scenario) {
      const v = view(job);
      if (v.status === 'queued' || v.status === 'running' || v.status === 'succeeded') return { job, changed: false };
      if (v.status === 'rejected' || !job.outcome.retryable) {
        const e = new Error(v.status === 'rejected' ? 'A rejected photo cannot be retried. Replace the photo and start a new analysis.' : 'This failure is not retryable.');
        e.status = 409; e.code = 'JOB_NOT_RETRYABLE'; throw e;
      }
      if (live) {
        const wait = throttle(job.deviceId);
        if (wait) throw Object.assign(Error("Try again later."), {status:429,code:"TOO_MANY_JOBS",retryAfterSec:wait});
      }
      job.attempt += 1; job.attemptStartedMs = now(); job.expiresAtMs = now() + JOB_TTL_MS;
      if (live) live(job); else plan(job, scenario);
      return { job, changed: true };
    },
    size: () => jobs.size,
  };
}

module.exports = { createJobs, SCENARIOS, TRANSPORT_SCENARIOS };
