const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const swaggerUi = require('swagger-ui-express');
const OpenApiValidator = require('express-openapi-validator');

const { loadSpec } = require('./spec');
const { createJobs } = require('./jobs');
const { randomUUID } = require('node:crypto');

const START = Date.now();
const BOOT_ID = randomUUID();
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, code, public: true });
}

function createApp(opts = {}) {
  const spec = loadSpec();
  const jobs = createJobs(opts.jobs);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '50kb' }));

  if (opts.rateLimit !== false) {
    app.use(rateLimit({
      windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false,
      handler: (req, res) => res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded. Try again in a minute.' } }),
    }));
  }

  app.get('/openapi.json', (req, res) => res.json(spec));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, {
    customSiteTitle: 'NestDecor API docs',
    swaggerOptions: { tagsSorter: 'alpha', operationsSorter: 'alpha', docExpansion: 'list', persistAuthorization: true, tryItOutEnabled: true },
  }));
  app.get('/', (req, res) => res.redirect('/docs'));

  app.use(OpenApiValidator.middleware({
    apiSpec: spec,
    validateRequests: { allowUnknownQueryParameters: false },
    fileUploader: { limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } },
    validateResponses: !!opts.validateResponses,
    validateSecurity: false,
    ignorePaths: /^\/(docs|openapi\.json)(\/|$)/,
  }));

  const deviceOf = req => req.get('x-device-id') || 'anonymous';

  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      uptimeSeconds: Math.round((Date.now() - START) / 1000),
      bootId: BOOT_ID,
      startedAt: new Date(START).toISOString(),
      analysisJobs: jobs.size(),
    });
  });

  const isImage = b => b.length > 12 && (
    b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
  );
  const csv = v => (v ? String(v).split(',').map(x => x.trim()).filter(Boolean) : []);
  const jobHeaders = (res, view) => {
    res.set('Cache-Control', 'no-store');
    if (view.pollAfterMs) res.set('Retry-After', String(Math.ceil(view.pollAfterMs / 1000)));
  };

  app.post('/api/analysis-jobs', (req, res) => {
    const scenario = jobs.scenarioFrom(req.get('x-debug-scenario'));
    if (scenario.httpStatus) {
      const st = scenario.httpStatus;
      if (st !== 504) res.set('Retry-After', '5');
      throw httpError(st, { 429: 'TOO_MANY_REQUESTS', 503: 'SERVICE_UNAVAILABLE', 504: 'GATEWAY_TIMEOUT' }[st], `Simulated ${st} (X-Debug-Scenario).`);
    }
    const file = (req.files || []).find(f => f.fieldname === 'photo');
    if (!file) throw httpError(400, 'PHOTO_REQUIRED', 'The "photo" file is required.');
    if (!isImage(file.buffer)) throw httpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'The photo must be a JPEG, PNG or WebP image.');
    const b = req.body;
    const consentAt = new Date(b.consentAcceptedAt);
    const nowMs = jobs.nowMs();
    if (Number.isNaN(consentAt.getTime()) || consentAt.getTime() > nowMs + 5 * 60 * 1000) {
      throw httpError(400, 'CONSENT_REQUIRED', 'consentAcceptedAt must be the time the user accepted cloud processing (not in the future).');
    }
    const phase = b.phase || 'full';
    let context;
    if (phase === 'needs' || phase === 'plan') {
      try { context = JSON.parse(b.context); }
      catch { throw httpError(400, 'VALIDATION_ERROR', 'A valid phase context is required.'); }
      if (!context || typeof context !== 'object' || Array.isArray(context))
        throw httpError(400, 'VALIDATION_ERROR', 'Invalid phase context.');
    }
    const budgetVnd = Number(b.budgetVnd), minItems = Number(b.minItems), maxItems = Number(b.maxItems);
    if (phase !== 'observe' && (!Number.isInteger(budgetVnd) || budgetVnd < 100000 || budgetVnd > 1e9)) throw httpError(400, 'VALIDATION_ERROR', 'budgetVnd must be between 100000 and 1000000000.');
    if (phase !== 'observe' && (!Number.isInteger(minItems) || !Number.isInteger(maxItems) || minItems < 1 || maxItems < 1 || minItems > 12 || maxItems > 12)) throw httpError(400, 'VALIDATION_ERROR', 'minItems and maxItems must be between 1 and 12.');
    if (phase !== 'observe' && minItems > maxItems) throw httpError(400, 'VALIDATION_ERROR', 'minItems must not be greater than maxItems.');
    const fields = phase === 'observe' ? { phase } : {
      ...(b.phase ? { phase } : {}), ...(context ? { context } : {}),
      budgetVnd, minItems, maxItems, style: b.style || 'auto', prompt: (b.prompt || '').trim(),
      excludeItems: csv(b.excludeItems), keepItems: csv(b.keepItems), replaceItems: csv(b.replaceItems), addItems: csv(b.addItems),
    };
    const { job, replayed } = jobs.create({
      deviceId: deviceOf(req), idempotencyKey: req.get('idempotency-key'), photo: file.buffer, fields, scenario: scenario.name,
    });
    const view = jobs.view(job);
    jobHeaders(res, view);
    res.set('Location', `/api/analysis-jobs/${job.id}`).set('Idempotent-Replayed', String(replayed));
    res.status(replayed ? 200 : 202).json(view);
  });

  const getJob = req => {
    const j = jobs.get(deviceOf(req), req.params.jobId);
    if (!j) throw httpError(404, 'JOB_NOT_FOUND', 'Job not found. It may have expired, or the server restarted. Start the analysis again with the same Idempotency-Key.');
    return j;
  };

  app.get('/api/analysis-jobs/:jobId', (req, res) => {
    const view = jobs.view(getJob(req));
    jobHeaders(res, view);
    res.json(view);
  });

  app.post('/api/analysis-jobs/:jobId/retry', (req, res) => {
    const scenario = jobs.scenarioFrom(req.get('x-debug-scenario'));
    const { job, changed } = jobs.retry(getJob(req), scenario.name);
    const view = jobs.view(job);
    jobHeaders(res, view);
    res.status(changed ? 202 : 200).json(view);
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let status = err.status || err.statusCode || 500;
    let code = err.code && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code) ? err.code : null;
    let message = err.message || 'Unexpected error.';
    if (!code) {
      code = { 400: 'VALIDATION_ERROR', 401: 'UNAUTHORIZED', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED', 413: 'PAYLOAD_TOO_LARGE', 415: 'UNSUPPORTED_MEDIA_TYPE', 422: 'UNPROCESSABLE' }[status] || (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR');
    }
    if (err.code === 'LIMIT_FILE_SIZE' || (status === 413 && req.path.startsWith('/api/analysis-jobs'))) { status = 413; code = 'PHOTO_TOO_LARGE'; message = `The photo is larger than ${MAX_PHOTO_BYTES / 1048576} MB. Compress it on the device before uploading.`; }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') { status = 400; code = 'VALIDATION_ERROR'; message = 'Only one file field named "photo" is accepted.'; }
    if (status === 400 && /idempotency-key/i.test(message) && /required|missing/i.test(message)) { code = 'IDEMPOTENCY_KEY_REQUIRED'; message = 'The Idempotency-Key header is required (16-64 characters: letters, digits, - or _).'; }
    if (status === 400 && /required property 'photo'/.test(message)) { code = 'PHOTO_REQUIRED'; message = 'The "photo" file is required.'; }
    if (status === 400 && /required property 'consentAcceptedAt'/.test(message)) { code = 'CONSENT_REQUIRED'; message = 'consentAcceptedAt is required: the app must ask the user to accept cloud processing first.'; }
    if (err.retryAfterSec) res.set('Retry-After', String(err.retryAfterSec));
    if (err.type === 'entity.parse.failed') { status = 400; code = 'VALIDATION_ERROR'; message = 'Request body is not valid JSON.'; }
    if (status >= 500 && !err.public) {
      console.error('[NestDecor] HTTP error:', err.name, err.code || status);
      code = 'INTERNAL_ERROR';
      message = 'Internal server error.';
    }
    res.status(status).json({ error: { code, message } });
  });

  return { app };
}

module.exports = { createApp };
