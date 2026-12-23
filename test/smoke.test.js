// Smoke test for every endpoint. Runs the app in-process with response validation ON,
// so any response that does not match openapi.yaml fails the test.
// Usage: npm test
const assert = require('assert');
const { createApp } = require('../src/app');

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n      ', e.message); process.exitCode = 1; }
}

(async () => {
  const { app } = createApp({ validateResponses: true, rateLimit: false, jobs: { mode: 'mock' } });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, headers: res.headers, text };
  };

  console.log('Health and docs');
  await t('GET /health', async () => {
    const r = await call('GET', '/health');
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.status, 'ok');
  });
  await t('GET /openapi.json serves the spec', async () => {
    const r = await call('GET', '/openapi.json'); assert.strictEqual(r.status, 200); assert.strictEqual(r.json.openapi, '3.0.3');
  });
  await t('GET /docs serves Swagger UI', async () => {
    const r = await call('GET', '/docs/'); assert.strictEqual(r.status, 200); assert.ok(r.text.includes('swagger-ui'));
  });

  await t('unknown route and wrong method give JSON errors', async () => {
    const nf = await call('GET', '/api/nope'); assert.strictEqual(nf.status, 404); assert.strictEqual(nf.json.error.code, 'NOT_FOUND');
    const m = await call('POST', '/health'); assert.ok([404, 405].includes(m.status)); assert.ok(m.json && m.json.error);
  });

  server.close();
  console.log(`\n${passed} checks passed${process.exitCode ? ', with FAILURES' : ''}`);
})();
