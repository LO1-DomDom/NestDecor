// Multiple-choice knapsack. One row per need, exact integer VND costs.
import { fail, validateBundle, categoryLabels } from './domain.js';

export function feasibleProducts(needs, products, prefs) {
  const groups = needs.map((n) => {
    const rows = products.filter((p) => p.needId === n.id);
    return { n, rows, min: Math.min(...rows.map((p) => p.priceVnd)) };
  });
  const required = groups.filter((g) => g.n.priority === 'required');
  const missing = required
    .filter((g) => !g.rows.length)
    .map((g) => g.n.category);
  if (missing.length)
    fail(
      'REQUIRED_PRODUCT_UNAVAILABLE',
      'Thiếu sản phẩm phù hợp cho ' +
        missing.map((c) => categoryLabels[c]).join(', ') +
        '.',
      { categories: missing },
    );
  if (required.length > prefs.maxItems)
    fail('ITEM_COUNT_INFEASIBLE', 'Số nhóm bắt buộc vượt mức tối đa.');
  const optional = groups
    .filter((g) => g.n.priority !== 'required' && g.rows.length)
    .sort((a, b) => a.min - b.min);
  const availableGroups = required.length + optional.length;
  if (availableGroups < prefs.minItems)
    fail(
      'ITEM_COUNT_INFEASIBLE',
      'Có ' +
        availableGroups +
        '/' +
        prefs.minItems +
        ' nhóm phù hợp. Hãy điều chỉnh yêu cầu.',
      { availableGroups },
    );
  const sum = (arr) => arr.reduce((s, g) => s + g.min, 0);
  const minimumRequiredBudgetVnd =
    sum(required) +
    sum(optional.slice(0, Math.max(0, prefs.minItems - required.length)));
  if (minimumRequiredBudgetVnd > prefs.budgetVnd)
    fail(
      'BUDGET_INFEASIBLE',
      'Giá tối thiểu trong các kết quả hiện có là ' +
        minimumRequiredBudgetVnd.toLocaleString('vi-VN') +
        ' ₫.',
      { minimumRequiredBudgetVnd },
    );
  // Force one candidate into the basket, fill every other slot as cheaply
  // as possible. Never reject a product just because it costs > B / minItems.
  return groups.flatMap((group) => {
    const other = required.filter((g) => g !== group);
    if (other.length >= prefs.maxItems) return [];
    const slots = Math.max(0, prefs.minItems - 1 - other.length);
    const reserve =
      sum(other) + sum(optional.filter((g) => g !== group).slice(0, slots));
    return group.rows.filter((p) => p.priceVnd + reserve <= prefs.budgetVnd);
  });
}

export function maximize(needs, products, prefs) {
  const allowed = products.filter((p) => p.score > 0);
  const available = feasibleProducts(needs, allowed, prefs);
  // For a fixed count and utility, retain only the cheapest partial plan.
  // A cheaper plan with equal or higher utility dominates for every suffix.
  let states = [{ count: 0, value: 0, cost: 0, ids: [] }];
  let peak = 1;
  for (const n of needs) {
    const choices = available.filter((p) => p.needId === n.id);
    if (n.priority !== 'required') choices.push(null);
    const buckets = Array.from({ length: prefs.maxItems + 1 }, () => new Map());
    for (const s of states)
      for (const p of choices) {
        const count = s.count + Number(!!p);
        const cost = s.cost + (p?.priceVnd ?? 0);
        if (count > prefs.maxItems || cost > prefs.budgetVnd) continue;
        const value = s.value + (p?.score ?? 0) * n.importance;
        const bucket = buckets[count];
        if ((bucket.get(value)?.cost ?? Infinity) <= cost) continue;
        bucket.set(value, {
          count,
          cost,
          value,
          ids: p ? [...s.ids, p.id] : s.ids,
        });
      }
    states = [];
    for (const bucket of buckets) {
      let bestCost = Infinity;
      for (const s of [...bucket.values()].sort((a, b) => b.value - a.value)) {
        if (s.cost >= bestCost) continue;
        states.push(s);
        bestCost = s.cost;
      }
    }
    peak = Math.max(peak, states.length);
  }
  const best = states
    .filter((s) => s.count >= prefs.minItems)
    .sort((a, b) => b.value - a.value || a.cost - b.cost)[0];
  if (!best) fail('NO_SUITABLE_BUNDLE', 'Không có phương án thỏa yêu cầu.');
  const bundle = { id: 'bundle_1', productIds: best.ids, totalVnd: best.cost };
  validateBundle(bundle, needs, allowed, prefs);
  return { bundle, utility: best.value, peak };
}
