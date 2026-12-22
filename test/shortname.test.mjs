import test from 'node:test';
import assert from 'node:assert/strict';
import { describeProduct, rerank } from '../src/ai/rerank.js';
import { screen } from '../src/ai/screen.js';
const chair = {
  id: 'chair-1',
  needId: 'chair',
  category: 'chair',
  title:
    'Bàn ghế thư giãn ban công, ghế tựa lưng, ghế mây cho người già, ghế mây thủ công trong nhà và ngoài trời',
};
const table = {
  id: 'table-1',
  needId: 'table',
  category: 'table',
  title: 'Bàn trà gỗ mặt oval chân thấp màu be',
};
test('retain grounded descriptive names, reject generic or invented variants', () => {
  assert.equal(
    describeProduct(table, 'Bàn trà gỗ mặt oval chân thấp màu be').source,
    'gemini',
  );
  for (const s of [
    'Bàn',
    'Bàn trà gỗ óc chó chân thấp',
    'Bàn trà gỗ màu đen chân thấp',
    null,
  ]) {
    const label = describeProduct(table, s);
    assert.equal(label.source, 'title');
    assert.match(label.shortName, /oval chân thấp màu be/);
  }
  assert.match(
    describeProduct({ ...chair, title: 'Ghế' }, 'Ghế').shortName,
    /thiếu mô tả/,
  );
  assert.match(
    describeProduct(
      { ...chair, title: 'Ghế bành nhựa bãi biển tựa lưng' },
      'Ghế bành tựa lưng',
    ).shortName,
    /nhựa bãi biển/,
  );
});
test('screen maps by P key even out of order and does not modify merchant fields', async () => {
  const names = new Map();
  const products = await screen(
    [chair, table],
    [{ id: 'chair' }, { id: 'table' }],
    async (parts, schema) => {
      assert.ok(schema.required.includes('shortNames'));
      return {
        data: {
          verdicts: { P1: 'KEEP', P2: 'KEEP' },
          shortNames: [
            { productId: 'P2', shortName: 'Bàn' },
            {
              productId: 'P1',
              shortName: 'Ghế mây tựa lưng trong nhà và ngoài trời',
            },
          ],
        },
      };
    },
    () => {},
    'initial',
    null,
    names,
  );
  assert.equal(names.get(chair.id), 'Ghế mây tựa lưng trong nhà và ngoài trời');
  assert.equal(names.get(table.id), table.title);
  assert.deepEqual(products, [chair, table]);
  assert.equal(products[0].shortName, undefined);
});
const pool = Array.from({ length: 119 }, (_, i) => ({
  id: 'bundle_' + (i + 1),
  productIds: ['p_' + i, table.id],
  totalVnd: 1200000 + i,
}));
const products = [
  ...pool.map((b, i) => ({
    ...chair,
    id: b.productIds[0],
    title:
      i === 118 ? 'Ghế mây tựa lưng ban công' : 'Ghế nhựa bãi biển mẫu ' + i,
  })),
  table,
];
const base = {
  pool,
  bundles: pool.slice(0, 10),
  products,
  names: new Map(),
  analysis: { roomSummary: 'Phòng khách' },
  prefs: { prompt: 'Đọc sách', style: 'minimalism', budgetVnd: 3000000 },
  log: () => {},
};
const ids = ['B119', ...Array.from({ length: 9 }, (_, i) => 'B' + (i + 1))];
test('all 119 rows sent as names and totals. An unseen bundle can reach visual selection', async () => {
  const result = await rerank({
    ...base,
    gemini: async (parts) => {
      assert.equal(parts.length, 1);
      const rows = parts[0].text
        .split('\n')
        .filter((line) => line.startsWith('["B'))
        .map((x) => JSON.parse(x));
      assert.equal(rows.length, 119);
      assert.deepEqual(rows.at(-1), [
        'B119',
        1200118,
        'Ghế mây tựa lưng ban công',
        table.title,
      ]);
      return { data: { selectedBundleIds: ids } };
    },
  });
  assert.equal(result.length, 10);
  assert.equal(result[0].id, 'bundle_1');
  assert.deepEqual(result[0].productIds, pool[118].productIds);
});
test('unknown, repeated or incomplete top 10 and provider errors keep original shortlist', async () => {
  for (const x of [
    ids.slice(1),
    [...ids.slice(1), 'B777'],
    [...ids.slice(1), 'B1'],
    null,
  ]) {
    const result = await rerank({
      ...base,
      gemini: async () => {
        if (!x) throw Error();
        return { data: { selectedBundleIds: x } };
      },
    });
    assert.equal(result, base.bundles);
  }
});
test('small pool skips Gemini and passes all feasible bundles', async () => {
  let called = false;
  const result = await rerank({
    ...base,
    pool: pool.slice(0, 7),
    gemini: async () => {
      called = true;
    },
  });
  assert.equal(called, false);
  assert.equal(result.length, 7);
});
