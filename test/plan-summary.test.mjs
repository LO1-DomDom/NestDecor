import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePlan } from '../src/ai/plan-summary.js';

test('Summary describes only selected products', () => {
  const items = ['Cây trang trí', 'Ghế', 'Đèn', 'Bàn'].map(needLabel => ({ needLabel }));
  assert.equal(summarizePlan(items), 'Phương án gồm 4 món: cây trang trí, ghế, đèn và bàn.');
  assert.doesNotMatch(summarizePlan(items), /thảm/);
});

test('Single selected product has no extra conjunction', () => {
  assert.equal(summarizePlan([{ needLabel: 'Đèn' }]), 'Phương án gồm 1 món: đèn.');
});
