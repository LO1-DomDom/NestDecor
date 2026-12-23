import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import appModule from '../src/app.js';
import { randomUUID } from 'node:crypto';
import { selectInOrder } from '../src/ai/iterative.js';
import { observationScope } from '../src/ai/observation.js';
const { createApp } = appModule;

function queriesFor(state) {
  const suffix = state.previousQueries.length ? ' mới' : '';
  return {
    basic: state.current.id + ' đơn giản' + suffix,
    balanced: state.current.id + ' hài hòa' + suffix,
    premium: state.current.id + ' cao cấp' + suffix,
    reserve: state.reserveNeeds.map((n) => ({ id: n.id, minVnd: 10000 })),
  };
}
function fixture(steps, opts = {}) {
  const needs = ['chair', 'lamp', 'table', 'rug', 'shelf', 'plant'].map(
    (id) => ({
      id,
      label: id,
      priority: 'optional',
      searchQuery: 'tìm ' + id,
    }),
  );
  const prefs = { budgetVnd: 1000000, maxItems: 6, minItems: 4, ...opts };
  delete prefs.mockHint;
  delete prefs.generate;
  delete prefs.timeoutQuery;
  const input = {
    prefs,
    analysis: { needs, design: 'gỗ' },
    room: { photoBase64: 'ROOM' },
    observation: { detectedObjects: [] },
  };
  const events = [],
    calls = [],
    progress = [],
    queries = [];
  const providers = {
    async attach(items, parts) {
      for (const p of items)
        parts.push({ text: p.id }, { inlineData: { data: p.title } });
      return new Set(items.map((p) => p.id));
    },
    async search(n) {
      queries.push(n.searchQuery);
      if (opts.timeoutQuery === n.searchQuery) throw Object.assign(Error("timeout"), { name: "TimeoutError" });
      if (steps[Math.floor((queries.length - 1) / 3)] === 'offline')
        throw Object.assign(Error('offline'), { code: 'PROVIDER_ERROR' });
      return [100000, 600000, 1100000].map((priceVnd, i) => ({
        id: n.id + i,
        needId: n.id,
        needLabel: n.label,
        priceVnd,
        title: n.id + i,
        productUrl: n.id + i,
      }));
    },
    async gemini(parts, schema) {
      const state = JSON.parse(parts[0].text.split('\n').at(-1));
      calls.push({ state, parts });
      if (schema.properties.placements) {
        if (opts.positionError) throw Error('timeout');
        return {
          data: {
            placements: state.chosen.map((p) => ({
              id: p.id,
              anchorX: 0.5,
              anchorY: 0.8,
              placementHint: opts.mockHint ?? 'Đặt trên sàn cạnh cửa sổ.',
            })),
          },
        };
      }
      if (schema.properties.basic) return { data: opts.generate ? opts.generate(state) : queriesFor(state) };
      const step = steps[Math.floor((queries.length - 1) / 3)] ?? null;
      return {
        data: {
          selectedId: step === 'multi' ? 'C1' : step,
          saleUnit: step === 'multi' ? 'MULTI' : step ? 'SINGLE' : 'NONE',
          reason: 'thử',
          alternatives: [
            { id: 'C2', saleUnit: 'SINGLE', fit: 'Cùng kiểu dáng.' },
            { id: 'C2', saleUnit: 'SINGLE' },
            { id: 'C99', saleUnit: 'SINGLE' },
          ],

        },
      };
    },
  };
  return {
    input,
    events,
    calls,
    queries,
    progress,
    run: () =>
      selectInOrder(
        input,
        providers,
        (stage, snapshot) => progress.push({ stage, ...snapshot }),
        (e, d) => events.push({ e, ...d }),
      ),
  };
}
test('A successful choice resets the streak. Only final products go to placement', async () => {
  const f = fixture([null, null, 'C2', null, null, null, null, 'C1']);
  const { plan } = await f.run();
  assert.equal(f.queries.length, 21);
  assert.deepEqual(
    f.events.filter((x) => x.e === 'iter.decision').map((x) => x.misses),
    [1, 0, 1, 2],
  );
  assert.equal(f.events.filter((x) => x.e === 'iter.retry').length, 3);
  assert.ok(f.calls.every((c) => c.parts[1].inlineData.data === 'ROOM'));
  assert.deepEqual(
    f.calls.at(-1).state.chosen.map((x) => x.title),
    ['lamp1'],
  );
  assert.equal(plan.totalVnd, 600000);
});
test('No affordable results trigger query generation without pick calls', async () => {
  const f = fixture(['C2'], { budgetVnd: 650000 });
  const { plan } = await f.run();
  assert.equal(f.queries.length, 15);
  assert.equal(f.calls.length, 7);
  assert.equal(plan.items.length, 1);
});
test('Retry succeeds for same group without counting a miss', async () => {
  const f = fixture([null, 'C1'], { maxItems: 1, minItems: 1 });
  const { plan } = await f.run();
  assert.equal(f.queries.length, 6);
  assert.equal(new Set(f.queries).size, 6);
  assert.ok(f.queries.every((q) => q.startsWith('chair')));
  assert.ok(f.progress.some((p) => p.round === 1 && p.attempt === 2));
  assert.equal(plan.items[0].needId, 'chair');
  assert.equal(f.events.find((x) => x.e === 'iter.decision').misses, 0);
});
test('Exact cap keeps a costlier alternative out of the basket but visible for comparison', async () => {
  const f = fixture(['C1', 'C2'], { budgetVnd: 700000, minItems: 2 });
  const { plan } = await f.run();
  assert.equal(plan.totalVnd, 700000);
  assert.equal(plan.items[0].alternatives.length, 1);
  assert.equal(plan.items[0].alternatives[0].priceVnd, 600000);
  assert.equal(plan.items[0].alternatives[0].fit, 'Cùng kiểu dáng.');
  assert.equal(plan.items[1].alternatives.length, 0);
  assert.equal(f.queries.length, 6);
  const first = f.progress[0],
    second = f.progress.find((p) => p.round === 2);
  assert.equal(first.chosen.length, 0);
  assert.deepEqual(
    second.chosen.map((x) => x.id),
    ['chair0'],
  );
  assert.equal(second.remainingVnd, 600000);
  assert.equal(f.progress.at(-1).phase, 'placing');
  assert.equal(f.progress.at(-1).remainingVnd, 0);
  assert.equal(f.progress.at(-1).chosen.length, 2);
  assert.equal(f.progress.find((p) => p.phase === 'comparing').candidates, 2);
  assert.deepEqual(
    f.progress
      .filter((p) => p.round === 1 && p.phase === 'searching')
      .map((p) => p.finished),
    [0, 1, 2, 3],
  );
  assert.equal(
    f.events.find((e) => e.e === 'iter.locked').stop,
    'BUDGET_SPENT',
  );
});
test('No product after two misses never calls placement, even if model proposed a combo', async () => {
  const f = fixture(['multi', null, null, null, 'C1']);
  await assert.rejects(f.run(), { code: 'NO_SUITABLE_BUNDLE' });
  assert.equal(f.calls.length, 8);
});
test('Foreign model IDs and service failures are errors, not misses', async () => {
  for (const [step, code] of [
    ['C3', 'AI_SELECTION_INVALID'],
    ['offline', 'PROVIDER_ERROR'],
  ]) {
    const f = fixture([step]);
    await assert.rejects(f.run(), { code });
    assert.equal(f.queries.length, 3);
  }
});
test('Priority first, max count stops, missing positioning preserves the locked list', async () => {
  const f = fixture(['C1'], { maxItems: 1, minItems: 1, positionError: true });
  f.input.analysis.needs[2].priority = 'required';
  const { plan } = await f.run();
  assert.equal(plan.items[0].needId, 'table');
  assert.equal(plan.items[0].placement.status, 'uncertain');
  assert.equal(f.queries.length, 3);
});
test('Default live HTTP selects in order and only then calculates markers', async (t) => {
  process.env.GEMINI_API_KEY = 'test-only';
  process.env.SERPAPI_API_KEY = 'test-only';
  const { app } = createApp({
    validateResponses: true,
    rateLimit: false,
    jobs: { mode: 'live', maxCreatesPer10Min: 30 },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base =
    'http://127.0.0.1:' + server.address().port + '/api/analysis-jobs';
  const request = global.fetch;
  t.after(() => {
    global.fetch = request;
    server.close();
  });
  const jpeg = await sharp({
    create: { width: 40, height: 32, channels: 3, background: 'white' },
  })
    .jpeg()
    .toBuffer();

  const steps = [];
  let release;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  t.after(() => release());
  global.fetch = async (url, opts) => {
    const u = new URL(url);
    if (u.hostname === 'serpapi.com') {
      const q = u.searchParams.get('q');
      steps.push(q);
      return Response.json({
        shopping_results: [
          {
            title: q,
            price: '120.000 ₫',
            extracted_price: 120000,
            product_link: 'https://shop.example/' + steps.length,
            thumbnail: 'https://encrypted-tbn0.gstatic.com/' + steps.length,
          },
        ],
      });
    }
    if (u.hostname === 'encrypted-tbn0.gstatic.com') return new Response(jpeg);
    const body = JSON.parse(opts.body),
      schema = body.generationConfig.responseJsonSchema.properties,
      parts = body.contents[0].parts;
    assert.ok(parts[1].inlineData.data);
    let data;
    if (schema.observation) {
      assert.ok(parts[0].text.includes(observationScope));
      assert.equal(schema.observation.properties.detectedObjects.description, observationScope);
    }
    if (schema.needs) {
      assert.equal(schema.needs.items.properties.anchorX, undefined);
      assert.equal(schema.needs.items.properties.category, undefined);
      if (schema.observation) {
        assert.deepEqual(Object.keys(schema.observation.properties), ['detectedObjects']);
        assert.deepEqual(Object.keys(schema.observation.properties.detectedObjects.items.properties), ['label']);
      }
      steps.push(schema.observation ? 'analyze' : 'needs');
      data = {
        verdict: 'OK',
        design: 'gỗ',
        observation: { detectedObjects: [] },
        needs: ['chair', 'lamp', 'sofa'].map((id, i) => ({
          id,
          label: ['Ghế', 'Đèn', 'Sofa'][i],
          priority: 'optional',
          action: 'add',
          searchQuery: id + ' trong nhà',
        })),
      };
    } else if (schema.observation) {
      steps.push('observe');
      data = { verdict: 'OK', observation: { detectedObjects: [{ label: 'Bàn cạnh cửa sổ' }] } };
    } else if (schema.basic) {
      const state = JSON.parse(parts[0].text.split('\n').at(-1));
      if (state.chosen.length === 1) await hold;
      data = queriesFor(state);
    } else if (schema.selectedId) {
      assert.equal(
        parts.filter((p) => p.inlineData).length,
        steps.filter(v => v === 'pick').length === 0 ? 4 : 5,
      );
      steps.push('pick');
      data = {
        selectedId: 'C1',
        saleUnit: 'SINGLE',
        alternatives: [{ id: 'C2', saleUnit: 'SINGLE', fit: 'Phù hợp.' }],
        reason: 'Phù hợp',

      };
    } else {
      steps.push('place');
      assert.ok(schema.placements);
      assert.equal(parts.filter((p) => p.inlineData).length, 3);
      data = {
        placements: [
          { id: 'S2', anchorX: 0.8, anchorY: 0.75, placementHint: 'bên phải' },
          { id: 'S1', anchorX: 0.2, anchorY: 0.83, placementHint: 'bên trái' },
        ],
      };
    }
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }],
    });
  };
  const consentAcceptedAt = new Date().toISOString();
  async function upload(extra = {}, key = randomUUID()) {
    const body = new FormData();
    body.append('photo', new Blob([jpeg], { type: 'image/jpeg' }), 'room.jpg');
    for (const [k, v] of Object.entries({
      consentAcceptedAt,
      budgetVnd: '500000',
      minItems: '1',
      maxItems: '3',
      style: 'auto',
      keepItems: 'bed',
      ...extra,
    }))
      if (extra.phase !== 'observe' || ['consentAcceptedAt', 'phase'].includes(k))
        body.append(k, v);
    const r = await request(base, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key, 'X-Debug-Scenario': 'http_503' },
    });
    const data = await r.json();
    assert.ok([200, 202].includes(r.status), JSON.stringify(data));
    return data.jobId;
  }
  async function poll(id) {
    for (let i = 0; i < 200; i++) {
      const r = await request(base + '/' + id);
      const job = await r.json();
      assert.equal(r.status, 200, JSON.stringify(job));
      if (!['queued', 'running'].includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    throw Error('poll timeout');
  }

  const id = await upload({ minItems: '2', maxItems: '2' });
  try {
    const other = await request(base + '/' + id, {
      headers: { 'X-Device-Id': 'other-device' },
    });
    assert.equal(other.status, 404);
    let snapshot;
    for (let i = 0; i < 150; i++) {
      const response = await request(base + '/' + id);
      snapshot = await response.json();
      assert.equal(response.status, 200, JSON.stringify(snapshot));
      if (snapshot.progress?.round === 2 || snapshot.stage === 'done') break;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    assert.equal(snapshot.status, 'running', JSON.stringify(snapshot));
    assert.ok(snapshot.elapsedMs >= 0);
    assert.equal(snapshot.progress.phase, 'planning');
    assert.deepEqual(snapshot.progress.needs[1], { id: 'lamp', label: 'Đèn' });
    assert.deepEqual(snapshot.progress.needs[2], { id: 'sofa', label: 'Sofa' });
    assert.equal(snapshot.progress.remainingVnd, 380000);
    assert.equal(snapshot.progress.chosen.length, 1);
    assert.deepEqual(Object.keys(snapshot.progress.chosen[0]).sort(), [
      'id',
      'imageUrl',
      'needId',
      'priceVnd',
      'title',
    ]);
    assert.ok(!snapshot.result);
    assert.doesNotMatch(
      JSON.stringify(snapshot),
      /photoBase64|searchQuery|api_key|prompt|inlineData|test-only/,
    );
  } finally {
    release();
  }
  const job = await poll(id);
  assert.equal(job.progress, undefined);
  assert.equal(job.status, 'succeeded', JSON.stringify(job));
  assert.deepEqual(steps, [
    'analyze',
    'chair đơn giản',
    'chair hài hòa',
    'chair cao cấp',
    'pick',
    'lamp đơn giản',
    'lamp hài hòa',
    'lamp cao cấp',
    'pick',
    'place',
  ]);
  assert.equal(job.result.plan.totalVnd, 240000);
  assert.equal(job.result.plan.items[0].alternatives[0].fit, 'Phù hợp.');
  assert.equal(job.result.plan.items[0].placement.anchorX, 0.2);

  steps.length = 0;
  const scan = await poll(await upload({ phase: 'observe' }));
  assert.equal(scan.status, 'succeeded', JSON.stringify(scan));
  assert.deepEqual(steps, ['observe']);
  assert.deepEqual(scan.result.detectedObjects, [{ id: 'o1', label: 'Bàn cạnh cửa sổ' }]);
  assert.equal(scan.result.needs, undefined);
  const context = { detectedObjects: [{ id: 'o1', label: 'Bàn đã sửa' }] };
  const prefs = { minItems: '2', maxItems: '2' };
  const needs = await poll(await upload({ ...prefs, phase: 'needs', context: JSON.stringify(context) }));
  assert.equal(needs.status, 'succeeded', JSON.stringify(needs));
  assert.deepEqual(steps, ['observe', 'needs']);
  assert.equal(needs.result.plan, undefined);
  assert.deepEqual(needs.result.detectedObjects, context.detectedObjects);
  const invalid = await poll(await upload({ ...prefs, phase: 'plan', context: JSON.stringify(context) }));
  assert.equal(invalid.error.code, 'INVALID_PREFERENCES');
  assert.deepEqual(steps, ['observe', 'needs']);
  steps.length = 0;
  const plan = await poll(await upload({ ...prefs, phase: 'plan', context: JSON.stringify(needs.result) }));
  assert.equal(plan.status, 'succeeded', JSON.stringify(plan));
  assert.equal(plan.result.plan.totalVnd, 240000);
  assert.equal(steps.includes('analyze') || steps.includes('needs') || steps.includes('observe'), false);
  assert.deepEqual(plan.result.detectedObjects, context.detectedObjects);
});

test('Gemini can choose rank 40 over 39 cheaper items, with images and room context', async () => {
  const input = {
    analysis: {
      needs: [
        {
          id: 'a',
          label: 'Ghế đọc sách',
          priority: 'required',
          searchQuery: 'ghế đọc sách',
        },
      ],
      design: 'Gỗ sáng',
    },
    prefs: { budgetVnd: 2000000, minItems: 1, maxItems: 1, prompt: 'Đọc sách' },
    room: { photoBase64: 'room' },
    observation: { detectedObjects: [] },
  };
  const providers = {
    search: async (_, pass, limit) =>
      Array.from(
        { length: limit },
        (_, k) =>
          k +
          (pass.endsWith('basic') ? 0 : pass.endsWith('balanced') ? 13 : 27),
      ).map((i) => ({
        id: 'row' + i,
        needId: 'a',
        needLabel: 'Ghế đọc sách',
        title: 'ghế ' + i,
        priceVnd: i === 39 ? 1550000 : 50000,
        productUrl: 'https://shop.example/' + i,
      })),
    attach: async (items, parts) => {
      for (const p of items)
        parts.push({ text: p.id }, { inlineData: { data: p.title } });
      return new Set(items.map((p) => p.id));
    },
    gemini: async (parts, schema) => {
      const state = JSON.parse(parts[0].text.split('\n').at(-1));
      if (schema.properties.basic) return { data: queriesFor(state) };
      if (schema.properties.placements) return { data: { placements: [] } };
      assert.equal(state.preferences.prompt, 'Đọc sách');
      assert.equal(state.design, 'Gỗ sáng');
      assert.equal(state.room, undefined);
      assert.equal(parts[1].inlineData.data, 'room');
      assert.equal(state.candidates.length, 40);
      assert.equal(parts.at(-1).inlineData.data, 'ghế 39');
      return {
        data: {
          selectedId: 'C40',
          saleUnit: 'SINGLE',
          reason: 'Phù hợp',
          alternatives: [{ id: 'C1', saleUnit: 'MULTI' }],

        },
      };
    },
  };
  const { plan } = await selectInOrder(
    input,
    providers,
    () => {},
    () => {},
  );
  assert.equal(plan.items[0].id, 'row39');
  assert.equal(plan.items[0].alternatives.length, 0);
  assert.equal(plan.totalVnd, 1550000);
});

test('Status labels in placementHint never reach preview or app', async () => {
  const f = fixture(Array(6).fill('C1'), { mockHint: 'suggested' });
  const { plan } = await f.run();
  assert.equal(plan.items.length, 6);
  assert.doesNotMatch(f.calls.at(-1).parts[0].text, /suggested|uncertain/);
  plan.items.forEach(({ placement: p }, i) => {
    assert.equal(
      p.placementHint,
      'Xem vị trí số ' + (i + 1) + ' trên ảnh phòng.',
    );
    assert.equal(p.status, 'suggested');
  });
});
test('A Vietnamese placement instruction survives unchanged', async () => {
  const { plan } = await fixture(['C1'], { minItems: 1, maxItems: 1 }).run();
  assert.equal(
    plan.items[0].placement.placementHint,
    'Đặt trên sàn cạnh cửa sổ.',
  );
});

test('Two distinct needs of the same kind can both be selected and placed', async () => {
  const f = fixture(['C1', 'C1'], { minItems: 2, maxItems: 2 });
  f.input.analysis.needs = [
    { id: 'reading', label: 'Ghế đọc sách', priority: 'optional', searchQuery: 'ghế đọc sách' },
    { id: 'working', label: 'Ghế làm việc', priority: 'optional', searchQuery: 'ghế làm việc' },
  ];
  const { plan } = await f.run();
  assert.deepEqual(plan.items.map(p => [p.needId, p.needLabel]), [
    ['reading', 'Ghế đọc sách'], ['working', 'Ghế làm việc']
  ]);
  assert.equal(plan.totalVnd, 200000);
  assert.equal(f.calls.at(-1).state.chosen.length, 2);
  assert.equal(plan.items[0].alternatives[0].needId, 'reading');
});

test('Invalid or repeated queries do not produce invented fallback keywords', async () => {
  const f = fixture(['C1'], {
    minItems: 1, maxItems: 1,
    generate: state => ({ ...queriesFor(state), basic: 'sofa', balanced: 'sofa', premium: 'https://example.com' }),
  });
  const { plan } = await f.run();
  assert.deepEqual(f.queries, ['sofa']);
  assert.equal(plan.items.length, 1);
});

test('A search timeout is counted as completed without discarding successful tiers', async () => {
  const f = fixture(['C1'], { minItems: 1, maxItems: 1, timeoutQuery: 'chair đơn giản' });
  const { plan } = await f.run();
  assert.equal(plan.items.length, 1);
  assert.equal(f.events.filter(x => x.e === 'iter.searchTimeout').length, 1);
  assert.equal(f.progress.filter(p => p.phase === 'searching').at(-1).finished, 3);
});

test('An invalid budget reserve is retried, never silently treated as zero', async () => {
  const f = fixture(['C1', 'C1'], {
    minItems: 2, maxItems: 2,
    generate: state => {
      const response = queriesFor(state);
      if (state.current.id === 'chair') response.reserve = [];
      return response;
    },
  });
  const { plan } = await f.run();
  assert.ok(f.events.filter(x => x.e === 'iter.invalidReserve').length === 2);
  assert.ok(f.queries.every(q => !q.startsWith('chair')));
  assert.equal(plan.items[0].needId, 'lamp');
});
