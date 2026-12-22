import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import appModule from '../src/app.js';
import { maximize, feasibleProducts } from '../src/ai/exact.js';
import { readScores } from '../src/ai/quality.js';
const { createApp } = appModule;

test('Exact score, price and feasible products agree with exhaustive enumeration', () => {
  let seed = 322;
  const rand = (n) =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let trial = 0; trial < 300; trial++) {
    const needs = Array.from({ length: 1 + rand(5) }, (_, id) => ({
      id,
      category: 'chair',
      importance: 1 + rand(5),
      priority: rand(3) ? 'optional' : 'required',
    }));
    const products = needs.flatMap((n) =>
      Array.from({ length: rand(5) }, (_, i) => ({
        id: n.id + '-' + i,
        needId: n.id,
        priceVnd: 1 + rand(15),
        score: rand(11),
      })),
    );
    const minItems = 1 + rand(needs.length),
      maxItems = minItems + rand(needs.length - minItems + 1),
      budgetVnd = 1 + rand(48);
    const prefs = { minItems, maxItems, budgetVnd };
    let best = null;
    const possible = new Set();
    function visit(i, ids, cost, value) {
      if (cost > budgetVnd || ids.length > maxItems) return;
      if (i === needs.length) {
        if (ids.length < minItems) return;
        ids.forEach((id) => possible.add(id));
        if (
          !best ||
          value > best.value ||
          (value === best.value && cost < best.cost)
        )
          best = { cost, value };
        return;
      }
      const n = needs[i];
      if (n.priority !== 'required') visit(i + 1, ids, cost, value);
      for (const p of products)
        if (p.needId === i && p.score > 0)
          visit(
            i + 1,
            [...ids, p.id],
            cost + p.priceVnd,
            value + n.importance * p.score,
          );
    }
    visit(0, [], 0, 0);
    if (!best) {
      assert.throws(
        () => maximize(needs, products, prefs),
        (e) =>
          [
            'ITEM_COUNT_INFEASIBLE',
            'BUDGET_INFEASIBLE',
            'REQUIRED_PRODUCT_UNAVAILABLE',
          ].includes(e.code),
      );
      continue;
    }
    assert.deepEqual(
      new Set(
        feasibleProducts(
          needs,
          products.filter((x) => x.score),
          prefs,
        ).map((x) => x.id),
      ),
      possible,
    );
    const { utility, bundle } = maximize(needs, products, prefs);
    assert.deepEqual({ cost: bundle.totalVnd, value: utility }, best);
  }
});
test('480 candidates and 12 distinct groups', () => {
  const needs = Array.from({ length: 12 }, (_, id) => ({
    id,
    importance: 1 + (id % 5),
    priority: 'optional',
  }));
  const products = needs.flatMap((n) =>
    Array.from({ length: 40 }, (_, i) => ({
      id: n.id + '-' + i,
      needId: n.id,
      score: i + 1,
      priceVnd: 10000 * (i + 1),
    })),
  );
  const r = maximize(needs, products, {
    minItems: 4,
    maxItems: 12,
    budgetVnd: 4800000,
  });
  assert.equal(r.bundle.totalVnd, 4800000);
  assert.equal(r.bundle.productIds.length, 12);
});
test('Duplicate, missing, unknown, invalid and vetoed scores cannot become alternatives', () => {
  const products = Array.from({ length: 6 }, (_, id) => ({ id }));
  const rows = [
    [1, 0],
    [2, 1],
    [2, 80],
    [3, 101],
    [4, 99],
    [7, 100],
    [5, 1.5],
  ];
  const result = readScores(
    { ratings: rows.map(([id, score]) => ({ id, score, saleUnit: 'SINGLE' })) },
    products,
    () => {},
  );
  assert.deepEqual(
    result.kept.map((x) => x.id),
    [3],
  );
  assert.equal(result.invalid, 4);
  assert.throws(() => readScores({ ratings: [] }, products, () => {}), {
    code: 'AI_SELECTION_INVALID',
  });
});

test('HTTP Quality uses two Gemini calls, real room twice, correct image IDs and product beyond rank ten', async (t) => {
  process.env.GEMINI_API_KEY = 'test-only';
  process.env.SERPAPI_API_KEY = 'test-only';
  process.env.NESTDECOR_PIPELINE='quality';
  process.env.NESTDECOR_REFINE_ANCHORS = '1';
  process.env.NESTDECOR_BUDGET_SEARCH = '1';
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
  const categories = ['chair', 'lamp', 'rug', 'table'];
  let calls = 0,
    searches = 0,
    room;
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://encrypted-tbn0.gstatic.com/'))
      return new Response(jpeg);
    if (String(url).startsWith('https://serpapi.com/')) {
      searches++;
      const cat = new URL(url).searchParams.get('q').split(' ')[0];
      const prices =
        cat === 'chair'
          ? [90000, 1000, 1608000, ...Array(7).fill(1000), 868000, 2999999]
          : [400000];
      return Response.json({
        shopping_results: prices.map((v, i) => ({
          title:
            cat === 'chair'
              ? i === 10
                ? 'Ghế mây'
                : i === 0
                  ? 'Ghế nhựa cam'
                  : i === 2
                    ? 'Bộ bàn ghế thư giãn gỗ tự nhiên'
                    : 'Phụ kiện'
              : cat,
          product_id: cat + i,
          price: v + ' ₫',
          extracted_price: v,
          product_link: 'https://shop.example/' + cat + i,
          thumbnail:
            i === 1
              ? 'https://invalid.example/test'
              : 'https://encrypted-tbn0.gstatic.com/' + cat + i,
        })),
      });
    }
    calls++;
    const body = JSON.parse(opts.body),
      parts = body.contents[0].parts;
    const schema = body.generationConfig.responseJsonSchema.properties;
    let data;
    if (schema.needs) {
      assert.ok(schema.design);
      room = parts[1].inlineData.data;
      data = {
        verdict: 'OK',
        design: 'Mây tự nhiên',
        roomSummary: 'Phòng khách',
        observation: {
          style: 'minimalism',
          palette: ['#ffffff'],
          lightLevel: 'normal',
          detectedObjects: [],
          quality: { brightness: 0.7, sharpness: 0.8 },
        },
        needs: categories.map((category, i) => ({
          id: 'n' + i,
          category,
          priority: 'optional',
          action: 'add',
          reason: 'Đọc sách',
          searchQuery: category + ' phòng khách',
          importance: 5 - i,
          placementHint: 'Gần cửa sổ',
          anchorX: i ? null : 0.7,
          anchorY: 0.8,
        })),
      };
    } else {
      assert.ok(schema.ratings.items.required.includes('saleUnit'));
      // Guard the actual prompt sent to Gemini, including the scoring loophole.
      assert.match(parts[0].text, /Chỉ dùng trường title/);
      assert.match(parts[0].text, /SINGLE mặc định/);
      assert.match(parts[0].text, /MULTI chỉ khi tiêu đề/);
      assert.match(parts[0].text, /UNCLEAR chỉ khi chính tiêu đề/);
      assert.match(parts[0].text, /không được dùng làm lý do hạ điểm, chấm 0/);
      assert.match(parts[0].text, /ảnh ba ghế khác màu/);
      assert.equal(parts[1].inlineData.data, room);
      const { listings, design } = JSON.parse(parts[0].text.split('\n').at(-1));
      assert.equal(design, 'Mây tự nhiên');
      assert.equal(listings.length, 14);
      assert.equal(listings[1].hasPhoto, false);
      assert.equal(parts.filter((x) => x.inlineData).length, 14);
      assert.equal(parts[4].text, 'Thumbnail productId=3');
      data = {
        ratings: listings.reverse().map((p) => ({
          id: p.id,
          saleUnit:
            p.priceVnd === 1608000
              ? 'MULTI'
              : p.priceVnd === 1000
                ? 'UNCLEAR'
                : 'SINGLE',
          score:
            p.priceVnd === 1608000
              ? 100
              : p.priceVnd === 1000
                ? 0
                : p.priceVnd === 90000
                  ? 3
                  : 97,
          reason: 'Đúng công dụng',
        })),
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
  const job = await poll(
    await upload({ budgetVnd: '3000000', minItems: '4', maxItems: '6' }),
  );
  assert.equal(job.status, 'succeeded', JSON.stringify(job));
  assert.equal(calls, 2);
  assert.equal(searches, 4);
  const plan = job.result.plan;
  assert.equal(plan.totalVnd, 2068000);
  assert.equal(plan.items[0].title, 'Ghế mây');
  assert.equal(plan.items[0].alternatives.length, 1);
  assert.equal(plan.items[0].placement.anchorX, 0.7);
  assert.equal(plan.items[1].placement.status, 'uncertain');
});

test('Only SINGLE can survive, even when the model awards a combo full points', () => {
  const products = [
    'Ghế đơn',
    'Bộ bàn ghế',
    'Đôi ghế',
    'Giá tùy biến thể',
    'Thiếu nhãn',
    'Sai nhãn',
  ].map((title, id) => ({ title, id }));
  const ratings = [
    'SINGLE',
    'MULTI',
    'MULTI',
    'UNCLEAR',
    undefined,
    'single',
  ].map((saleUnit, i) => ({ id: i + 1, saleUnit, score: 100 }));
  let audit;
  const { kept, invalid } = readScores({ ratings }, products, (_, data) => {
    audit = data.rows;
  });
  assert.deepEqual(
    kept.map((p) => p.title),
    ['Ghế đơn'],
  );
  assert.equal(invalid, 2);
  assert.deepEqual(
    audit.map((r) => r.score),
    [100, 0, 0, 0, null, null],
  );
  assert.equal(audit[1].rawScore, 100);
});
