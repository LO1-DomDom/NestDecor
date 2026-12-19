// End-to-end check of the reference client (docs/nestdecor-client.ts) against the real server,
// including a flaky proxy (503 twice) and a "server restart" that loses the job.
// Needs Node 22.18+ (runs the .ts file directly). Usage: npm run test:client
const assert = require('assert');
const express = require('express');
const { createApp } = require('../src/app');

(async () => {
  const { createClient, ApiError } = await import('../docs/nestdecor-client.ts');
  let passed = 0;
  const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { console.error('  FAIL', name, '\n      ', e.stack); process.exitCode = 1; } };

  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]), Buffer.from('room'.repeat(300))]);
  let flaky503 = 0, posts = 0;
  const mount = (port) => {
    const { app } = createApp({ rateLimit: false, jobs: { delayMs: 400 } });
    const outer = express();
    outer.use((req, res, next) => {
      if (req.method === 'POST' && req.path === '/api/analysis-jobs') { posts++; if (flaky503 > 0) { flaky503--; return res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'waking up' } }); } }
      next();
    });
    outer.use(app);
    return new Promise(r => { const s = outer.listen(port, () => r(s)); });
  };
  let server = await mount(0); const port = server.address().port;
  const waking = []; let paused = 0;
  const client = createClient({
    baseUrl: `http://127.0.0.1:${port}`, deviceId: 'client-test',
    makePhotoPart: () => new Blob([jpeg], { type: 'image/jpeg' }),
    sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 30))),   // compress waits, keep the order of events
    onWaking: w => waking.push(w), onPaused: () => paused++,
  });
  // makePhotoPart returns a Blob, but FormData.append(name, blob) needs a filename for a file part
  const origAppend = FormData.prototype.append;
  FormData.prototype.append = function (n, v, f) { return n === 'photo' ? origAppend.call(this, n, v, 'room.jpg') : origAppend.call(this, n, v); };

  const req = (key, extra = {}) => ({ idempotencyKey: key, photoUri: 'file:///room.jpg', consentAcceptedAt: new Date(Date.now() - 1000).toISOString(), budgetVnd: 3_000_000, minItems: 3, maxItems: 6, style: 'minimalism', keepItems: ['bed'], ...extra });

  await t('warm-up returns bootId', async () => { const h = await client.warmUp(); assert.ok(h.bootId); });
  await t('happy path: start -> poll -> succeeded', async () => {
    const job = await client.start(req('happy-path-key-0001'));
    assert.strictEqual(job.clientState, 'Analyzing');
    const done = await client.waitForResult(job.jobId);
    assert.strictEqual(done.status, 'succeeded'); assert.ok(done.result);
  });
  await t('two 503s are retried with the same key and create exactly one job', async () => {
    posts = 0; flaky503 = 2; waking.length = 0;
    const job = await client.start(req('flaky-key-000000002'));
    assert.strictEqual(posts, 3); assert.ok(waking.includes(true)); assert.strictEqual(waking.at(-1), false);
    const again = await client.start(req('flaky-key-000000002'));          // user taps again
    assert.strictEqual(again.jobId, job.jobId);
  });
  await t('exhausted retries call onPaused and throw NETWORK_UNAVAILABLE', async () => {
    flaky503 = 99; paused = 0;
    await assert.rejects(client.start(req('paused-key-00000003')), e => e instanceof ApiError && e.code === 'NETWORK_UNAVAILABLE');
    assert.strictEqual(paused, 1); flaky503 = 0;
  });
  await t('failed job can be retried and then succeeds', async () => {
    // the debug header is not sent by the client, so create the failing job directly, then use the client for retry
    const res = await fetch(`http://127.0.0.1:${port}/api/analysis-jobs`, { method: 'POST', headers: { 'Idempotency-Key': 'fail-key-000000000004', 'X-Device-Id': 'client-test', 'X-Debug-Scenario': 'ai_timeout' }, body: (() => { const f = new FormData(); f.append('photo', new Blob([jpeg], { type: 'image/jpeg' }), 'r.jpg'); f.append('consentAcceptedAt', new Date(Date.now() - 1000).toISOString()); f.append('budgetVnd', '3000000'); f.append('minItems', '3'); f.append('maxItems', '6'); return f; })() });
    const job = await res.json();
    const failed = await client.waitForResult(job.jobId);
    assert.strictEqual(failed.status, 'failed'); assert.strictEqual(failed.error.retryable, true);
    const retried = await client.retry(job.jobId); assert.strictEqual(retried.attempt, 2);
    const ok = await client.waitForResult(job.jobId); assert.strictEqual(ok.status, 'succeeded');
  });
  await t('server restart loses the job: 404 JOB_NOT_FOUND, then the same key starts a fresh job', async () => {
    const job = await client.start(req('restart-key-0000000005'));
    await new Promise(r => server.close(r));
    server = await mount(port);                                              // new process: new bootId, empty job store
    await assert.rejects(client.get(job.jobId), e => e instanceof ApiError && e.code === 'JOB_NOT_FOUND' && e.status === 404);
    const fresh = await client.start(req('restart-key-0000000005'));
    assert.notStrictEqual(fresh.jobId, job.jobId);
    assert.strictEqual((await client.waitForResult(fresh.jobId)).status, 'succeeded');
  });
  await t('server-side validation errors surface as ApiError with code and message', async () => {
    await assert.rejects(client.start(req('bad-range-key-00000006', { minItems: 9, maxItems: 2 })), e => e instanceof ApiError && e.status === 400 && /minItems/.test(e.message));
  });

  server.close();
  console.log(`\n${passed} client checks passed${process.exitCode ? ', with FAILURES' : ''}`);
})();
