process.env.PROVIDER_MODE = 'mock'; // Never spend live quota in contract tests.
// Contract tests for the analysis-job endpoints. Uses a fake clock, so no waiting.
// Usage: npm run test:jobs
const assert = require('assert');
const { createApp } = require('../src/app');

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n      ', e.message); process.exitCode = 1; }
}

(async () => {
  let clock = Date.parse('2026-12-20T09:00:00Z');
  const { app } = createApp({
    validateResponses: true, rateLimit: false,
    jobs: { delayMs: 4000, now: () => clock, maxCreatesPer10Min: 40, debugScenarios: true },
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const tick = ms => { clock += ms; };

  // 16 bytes of a JPEG header + payload is enough for the magic-byte check.
  const jpeg = (seed = 'a') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]), Buffer.from(seed.repeat(200))]);
  const uid = () => crypto.randomUUID();
  const form = ({ photo = jpeg(), consent = new Date(clock - 60000).toISOString(), extra = {}, omit = [] } = {}) => {
    const f = new FormData();
    if (!omit.includes('photo')) f.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'room.jpg');
    const fields = { consentAcceptedAt: consent, budgetVnd: '3000000', minItems: '3', maxItems: '6', style: 'minimalism', prompt: 'Warm and tidy', keepItems: 'bed', ...extra };
    for (const [k, v] of Object.entries(fields)) if (!omit.includes(k)) f.append(k, v);
    return f;
  };
  const post = async (key, body, headers = {}) => {
    const res = await fetch(base + '/api/analysis-jobs', { method: 'POST', headers: { ...(key ? { 'Idempotency-Key': key } : {}), 'X-Device-Id': 'dev-1', ...headers }, body });
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: res.status, json, headers: res.headers };
  };
  const call = async (method, path, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { 'X-Device-Id': 'dev-1', ...headers } });
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: res.status, json, headers: res.headers };
  };
  const finish = async (id) => { tick(60000); return call('GET', `/api/analysis-jobs/${id}`); };

  console.log('Create, poll, result');
  await t('POST returns 202 + jobId + Location; polling goes queued/running -> succeeded', async () => {
    const r = await post(uid(), form());
    assert.strictEqual(r.status, 202);
    assert.strictEqual(r.json.status, 'queued'); assert.strictEqual(r.json.clientState, 'Analyzing');
    assert.ok(r.headers.get('location').endsWith(r.json.jobId)); assert.strictEqual(r.headers.get('idempotent-replayed'), 'false');
    assert.strictEqual(r.headers.get('retry-after'), '2'); assert.strictEqual(r.json.pollAfterMs, 2000);
    tick(1500);
    const mid = await call('GET', `/api/analysis-jobs/${r.json.jobId}`);
    assert.strictEqual(mid.json.status, 'running'); assert.ok(mid.headers.get('retry-after'));
    tick(5000);
    const done = await call('GET', `/api/analysis-jobs/${r.json.jobId}`);
    assert.strictEqual(done.json.status, 'succeeded'); assert.strictEqual(done.json.clientState, 'Succeeded');
    assert.strictEqual(done.json.pollAfterMs, 0); assert.strictEqual(done.headers.get('retry-after'), null);
    assert.ok(done.json.result.detectedObjects.length >= 1);
    assert.deepStrictEqual(Object.keys(done.json.result).sort(), ['detectedObjects', 'disclaimer', 'source']);
    assert.deepStrictEqual(Object.keys(done.json.result.detectedObjects[0]).sort(), ['id', 'label']);
  });

  console.log('Idempotency');
  await t('same key + same content replays the same job (200); different content is 422', async () => {
    const key = uid();
    const a = await post(key, form());
    const b = await post(key, form());
    assert.strictEqual(b.status, 200); assert.strictEqual(b.json.jobId, a.json.jobId); assert.strictEqual(b.headers.get('idempotent-replayed'), 'true');
    const c = await post(key, form({ photo: jpeg('b') }));
    assert.strictEqual(c.status, 422); assert.strictEqual(c.json.error.code, 'IDEMPOTENCY_KEY_REUSED');
    const d = await post(key, form({ extra: { budgetVnd: '4000000' } }));
    assert.strictEqual(d.status, 422);
  });
  await t('the same key from another device is a different job', async () => {
    const key = uid();
    const a = await post(key, form());
    const b = await post(key, form(), { 'X-Device-Id': 'dev-2' });
    assert.strictEqual(b.status, 202); assert.notStrictEqual(a.json.jobId, b.json.jobId);
  });
  await t('missing or malformed Idempotency-Key is 400 IDEMPOTENCY_KEY_REQUIRED / VALIDATION_ERROR', async () => {
    const a = await post(null, form()); assert.strictEqual(a.status, 400); assert.strictEqual(a.json.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
    const b = await post('short', form()); assert.strictEqual(b.status, 400);
  });

  console.log('Validation');
  await t('photo, consent, type, size and ranges are validated', async () => {
    assert.strictEqual((await post(uid(), form({ omit: ['photo'] }))).json.error.code, 'PHOTO_REQUIRED');
    assert.strictEqual((await post(uid(), form({ omit: ['consentAcceptedAt'] }))).status, 400);
    const future = await post(uid(), form({ consent: new Date(clock + 3600e3).toISOString() }));
    assert.strictEqual(future.json.error.code, 'CONSENT_REQUIRED');
    const txt = await post(uid(), form({ photo: Buffer.from('this is not an image at all, sorry') }));
    assert.strictEqual(txt.status, 415);
    const badPng = await post(uid(), form({ photo: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20)]) }));
    assert.strictEqual(badPng.status, 415);
    const big = await post(uid(), form({ photo: Buffer.concat([jpeg(), Buffer.alloc(3 * 1024 * 1024)]) }));
    assert.strictEqual(big.status, 413); assert.strictEqual(big.json.error.code, 'PHOTO_TOO_LARGE');
    assert.strictEqual((await post(uid(), form({ extra: { minItems: '7', maxItems: '3' } }))).status, 400);
    assert.strictEqual((await post(uid(), form({ extra: { budgetVnd: '50' } }))).status, 400);
  });

  console.log('Failures, rejection and retry');
  await t('ai_timeout -> failed + retryable; retry reuses the job and then succeeds; double retry is safe', async () => {
    const r = await post(uid(), form(), { 'X-Debug-Scenario': 'ai_timeout' });
    const f = await finish(r.json.jobId);
    assert.strictEqual(f.json.status, 'failed'); assert.strictEqual(f.json.clientState, 'Failed');
    assert.strictEqual(f.json.error.code, 'AI_TIMEOUT'); assert.strictEqual(f.json.error.retryable, true);
    const rt = await call('POST', `/api/analysis-jobs/${r.json.jobId}/retry`);
    assert.strictEqual(rt.status, 202); assert.strictEqual(rt.json.attempt, 2); assert.strictEqual(rt.json.jobId, r.json.jobId);
    const again = await call('POST', `/api/analysis-jobs/${r.json.jobId}/retry`);
    assert.strictEqual(again.status, 200); assert.strictEqual(again.json.attempt, 2);
    const ok = await finish(r.json.jobId); assert.strictEqual(ok.json.status, 'succeeded');
    const noop = await call('POST', `/api/analysis-jobs/${r.json.jobId}/retry`);
    assert.strictEqual(noop.status, 200); assert.strictEqual(noop.json.status, 'succeeded');
  });
  await t('ai_rate_limited, ai_invalid_output and upstream_error map to failed job codes', async () => {
    for (const [sc, code] of [['ai_rate_limited', 'AI_RATE_LIMITED'], ['ai_invalid_output', 'AI_INVALID_OUTPUT'], ['upstream_error', 'UPSTREAM_ERROR']]) {
      const r = await post(uid(), form({ photo: jpeg(sc) }), { 'X-Debug-Scenario': sc });
      const f = await finish(r.json.jobId); assert.strictEqual(f.status, 200); assert.strictEqual(f.json.error.code, code);
    }
  });
  await t('rejected photos: reason shown, retry is 409, a new key with a new photo works', async () => {
    for (const [sc, code] of [['rejected_dark', 'TOO_DARK'], ['rejected_blurry', 'TOO_BLURRY'], ['rejected_not_room', 'NOT_A_ROOM']]) {
      const r = await post(uid(), form({ photo: jpeg(sc) }), { 'X-Debug-Scenario': sc });
      const f = await finish(r.json.jobId);
      assert.strictEqual(f.json.status, 'rejected'); assert.strictEqual(f.json.clientState, 'Rejected'); assert.strictEqual(f.json.rejection.code, code);
      const rt = await call('POST', `/api/analysis-jobs/${r.json.jobId}/retry`);
      assert.strictEqual(rt.status, 409); assert.strictEqual(rt.json.error.code, 'JOB_NOT_RETRYABLE');
    }
  });
  await t('slow scenario stays Analyzing for 5x the normal time', async () => {
    const r = await post(uid(), form({ photo: jpeg('slow') }), { 'X-Debug-Scenario': 'slow' });
    tick(10000); assert.strictEqual((await call('GET', `/api/analysis-jobs/${r.json.jobId}`)).json.status, 'running');
    tick(15000); assert.strictEqual((await call('GET', `/api/analysis-jobs/${r.json.jobId}`)).json.status, 'succeeded');
  });

  console.log('Transport errors, throttling, lost jobs');
  await t('http_429 / http_503 / http_504 fail the POST itself and create no job', async () => {
    for (const st of [429, 503, 504]) {
      const r = await post(uid(), form({ photo: jpeg('t' + st) }), { 'X-Debug-Scenario': 'http_' + st });
      assert.strictEqual(r.status, st);
      if (st !== 504) assert.ok(r.headers.get('retry-after'));
      assert.ok(r.json.error.code);
    }
  });
  await t('unknown or other-device job is 404 JOB_NOT_FOUND; expired job is 404', async () => {
    assert.strictEqual((await call('GET', `/api/analysis-jobs/${uid()}`)).json.error.code, 'JOB_NOT_FOUND');
    const r = await post(uid(), form({ photo: jpeg('own') }));
    assert.strictEqual((await call('GET', `/api/analysis-jobs/${r.json.jobId}`, { 'X-Device-Id': 'someone-else' })).status, 404);
    tick(25 * 3600e3);
    assert.strictEqual((await call('GET', `/api/analysis-jobs/${r.json.jobId}`)).status, 404);
  });
  await t('creating too many jobs in 10 minutes is 429 TOO_MANY_JOBS with Retry-After', async () => {
    let last;
    for (let i = 0; i < 45; i++) last = await post(uid(), form({ photo: jpeg('x' + i) }), { 'X-Device-Id': 'busy-device' });
    assert.strictEqual(last.status, 429); assert.strictEqual(last.json.error.code, 'TOO_MANY_JOBS'); assert.ok(Number(last.headers.get('retry-after')) > 0);
    tick(11 * 60e3);
    assert.strictEqual((await post(uid(), form({ photo: jpeg('again') }), { 'X-Device-Id': 'busy-device' })).status, 202);
  });
  await t('/health exposes bootId for cold-start detection', async () => {
    const h = await call('GET', '/health'); assert.ok(/^[0-9a-f-]{36}$/.test(h.json.bootId)); assert.ok(h.json.startedAt);
  });
  await t('debug scenarios are ignored when disabled', async () => {
    const { app: app2 } = createApp({ rateLimit: false, jobs: { delayMs: 10, debugScenarios: false } });
    const s2 = app2.listen(0);
    const res = await fetch(`http://127.0.0.1:${s2.address().port}/api/analysis-jobs`, { method: 'POST', headers: { 'Idempotency-Key': uid() + 'x', 'X-Debug-Scenario': 'http_504' }, body: form({ consent: new Date().toISOString() }) });
    assert.strictEqual(res.status, 202); s2.close();
  });

  server.close();
  console.log(`\n${passed} job checks passed${process.exitCode ? ', with FAILURES' : ''}`);
})();
