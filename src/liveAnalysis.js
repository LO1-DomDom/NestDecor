const { channel } = require('node:diagnostics_channel');

const messages = {
  TOO_DARK: 'Ảnh quá tối. Hãy bật đèn rồi chụp lại.',
  TOO_BLURRY: 'Ảnh quá mờ. Hãy giữ máy ổn định.',
  NOT_A_ROOM: 'Hãy chọn ảnh chụp bên trong phòng.',
};
const permanent = new Set(['NO_SUITABLE_BUNDLE', 'INVALID_IMAGE', 'INVALID_PREFERENCES']);
const MAX_PHOTOS = 8;
const MAX_ATTEMPTS = 3;
const RETRY_TTL_MS = 120000;

function resolveModel() {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
}

function outcome(error, attempt) {
  if (Object.hasOwn(messages, error.rejection))
    return { kind: 'rejected', code: error.rejection, message: messages[error.rejection] };

  const fixed = permanent.has(error.code);
  const code = fixed ? error.code
    : error.name === 'TimeoutError' ? 'AI_TIMEOUT'
    : error.code === 'RATE_LIMITED' ? 'AI_RATE_LIMITED'
    : error.name === 'ZodError' || ['AI_SELECTION_INVALID', 'ROOM_ANALYSIS_FAILED'].includes(error.code)
      ? 'AI_INVALID_OUTPUT' : 'UPSTREAM_ERROR';
  return {
    kind: 'failed', code,
    retryable: !fixed && ![400, 401, 403, 404].includes(error.details?.status) && attempt < MAX_ATTEMPTS,
    message: fixed ? error.message : 'Không hoàn tất được yêu cầu. Kiểm tra dịch vụ và hạn mức API.',
  };
}

function createLiveAnalysis(now = Date.now) {
  const config = {
    geminiKey: process.env.GEMINI_API_KEY,
    serpKey: process.env.SERPAPI_API_KEY,
    geminiModel: resolveModel(),
  };
  if (!config.geminiKey || !config.serpKey)
    throw new Error('Live requires GEMINI_API_KEY and SERPAPI_API_KEY');

  const photos = new Map();

  async function execute(job, entry) {
    try {
      const { run } = await import('./ai/iterative.js');
      job.result = await run(entry.photo, job.requirements, (stage, progress) => {
        job.liveStage = stage;
        job.progress = progress;
      }, { ...config, jobId: job.id, attempt: job.attempt });
      job.outcome = { kind: 'succeeded' };
    } catch (error) {
      channel('nestdecor.failure').publish({
        stage: job.liveStage, code: error.code || error.name, cause: error.cause?.code,
        detail: error.details?.detail || (error.issues
          ? error.issues.map(i => i.path.join('.') + ' ' + i.code).join(', ')
          : error.code === 'PROVIDER_ERROR' ? error.message : error.rejection || ''),
      });
      job.outcome = outcome(error, job.attempt);
    } finally {
      job.progress = undefined;
      job.finishAtMs = now();
      if (job.outcome?.retryable) {
        entry.timer = setTimeout(() => {
          if (photos.get(job.id) !== entry) return;
          photos.delete(job.id);
          job.outcome.retryable = false;
        }, RETRY_TTL_MS);
        entry.timer.unref();
      } else {
        photos.delete(job.id);
      }
    }
  }

  return function start(job, photo, attemptState = {}) {
    const previous = photos.get(job.id);
    if (!photo && !previous)
      throw Object.assign(new Error('Upload the photo again with a new key.'), {
        status: 409, code: 'JOB_NOT_RETRYABLE',
      });
    if (!previous && photos.size >= MAX_PHOTOS)
      throw Object.assign(new Error('Busy. Try again later.'), {
        status: 429, code: 'TOO_MANY_JOBS', retryAfterSec: 15,
      });
    clearTimeout(previous?.timer);
    const entry = { photo: photo || previous.photo };
    photos.set(job.id, entry);
    Object.assign(job, attemptState, {
      startAtMs: now(), finishAtMs: Infinity, liveStage: 'analyzing',
      progress: undefined, result: undefined, outcome: null,
    });
    void execute(job, entry);
  };
}

module.exports = { createLiveAnalysis, resolveModel };
