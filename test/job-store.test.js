const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobs } = require('../src/jobs');
const { resolveModel } = require('../src/liveAnalysis');

function fixture(options = {}) {
  let clock = Date.parse('2026-12-20T09:00:00Z');
  const jobs = createJobs({ mode: 'mock', delayMs: 10, now: () => clock,
    debugScenarios: true, maxCreatesPer10Min: 1, ...options });
  const create = (key, deviceId = 'device') => jobs.create({
    deviceId, idempotencyKey: key, photo: Buffer.from('room'), fields: {}, scenario: 'ok',
  });
  return { jobs, create, tick: ms => { clock += ms; } };
}

test('Replayed requests do not consume creation quota and expired jobs release keys', () => {
  const { jobs, create, tick } = fixture();
  const first = create('first').job;
  assert.equal(create('first').job.id, first.id);
  assert.throws(() => create('second'), { status: 429, code: 'TOO_MANY_JOBS' });
  tick(10 * 60 * 1000);
  assert.equal(create('second').replayed, false);
  tick(25 * 60 * 60 * 1000);
  assert.equal(jobs.get('device', first.id), null);
  assert.equal(jobs.size(), 0);
  assert.notEqual(create('first').job.id, first.id);
});

test('Job capacity preserves accepted jobs and allows idempotent replays', () => {
  const { jobs, create, tick } = fixture();
  const first = create('first', 'first-device').job;
  for (let i = 1; i < 2000; i++) create('key-' + i, 'device-' + i);
  assert.equal(jobs.size(), 2000);
  assert.throws(() => create('overflow', 'overflow'), { status: 429, code: 'TOO_MANY_JOBS' });
  assert.equal(jobs.get('first-device', first.id).id, first.id);
  assert.equal(create('first', 'first-device').replayed, true);
  tick(25 * 60 * 60 * 1000);
  assert.equal(jobs.size(), 0);
  assert.equal(create('overflow', 'overflow').replayed, false);
});

test('Debug scenarios reject inherited object properties', () => {
  const { jobs } = fixture();
  for (const value of ['constructor', 'toString', '__proto__'])
    assert.deepEqual(jobs.scenarioFrom(value), { name: 'ok' });
  assert.deepEqual(jobs.scenarioFrom('http_503'), { name: 'http_503', httpStatus: 503 });
});

test('Invalid job configuration is rejected at startup', () => {
  assert.throws(() => fixture({ maxCreatesPer10Min: 0 }), /MAX_JOBS_PER_10_MIN/);
  assert.throws(() => fixture({ delayMs: -1 }), /MOCK_AI_DELAY_MS/);
});

test('Explicit Gemini model is respected; otherwise use the default', () => {
  const old = process.env.GEMINI_MODEL;
  try {
    delete process.env.GEMINI_MODEL;
    assert.equal(resolveModel(), 'gemini-3.5-flash-lite');
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';
    assert.equal(resolveModel(), 'gemini-2.5-flash');
  } finally {
    if (old === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = old;
  }
});
