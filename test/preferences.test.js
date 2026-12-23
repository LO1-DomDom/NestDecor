const {test}=require('node:test');
const assert=require('node:assert/strict');

test('Preferences: preserve descriptions and exclusions', async () => {
  const { preferences } = await import('../src/ai/room-analysis.js');

  const p = preferences({
    budgetVnd: 3000000,
    minItems: 1,
    maxItems: 4,
    style: 'auto',
    prompt: '',
    keepItems: ['Đèn cạnh bàn'],
    replaceItems: ['Ghế cạnh cửa sổ', 'Tủ quần áo', 'Nệm'],
    addItems: [],
    excludeItems: ['Ghế cạnh bàn']
  });

  assert.deepEqual(p.keep, ['Đèn cạnh bàn']);
  assert.deepEqual(p.replace, ['Ghế cạnh cửa sổ', 'Tủ quần áo', 'Nệm']);
  assert.deepEqual(p.excluded, ['Ghế cạnh bàn']);
});
