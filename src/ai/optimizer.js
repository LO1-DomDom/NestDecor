import { fail, validateBundle } from "./domain.js";
export function rng(seed = 42) {
  let x = seed >>> 0;
  return () => {
    x += 0x6d2b79f5;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function diversity(a, b) {
  const ids = new Set(a.productIds);
  return (
    1 -
    b.productIds.filter((id) => ids.has(id)).length /
      Math.max(a.productIds.length, b.productIds.length)
  );
}
export function generateBundles(
  needs,
  products,
  p,
  { seed = 42, maxAttempts = 500, timeLimitMs = 250 } = {},
) {
  const start = performance.now(),
    random = rng(seed);
  const groups = needs.map((n) => ({
    ...n,
    products: products
      .filter((x) => x.needId === n.id)
      .sort((a, b) => a.priceVnd - b.priceVnd),
  }));
  const required = groups.filter((n) => n.priority === "required");
  const unavailable = required.filter((n) => !n.products.length);
  if (unavailable.length)
    fail(
      "REQUIRED_PRODUCT_UNAVAILABLE",
      "Không tìm được sản phẩm cho nhóm bắt buộc.",
      { categories: unavailable.map((x) => x.category) },
    );
  const optional = groups
    .filter((n) => n.priority !== "required" && n.products.length)
    .sort((a, b) => a.products[0].priceVnd - b.products[0].priceVnd);
  const minCost = (g) => g.reduce((s, n) => s + n.products[0].priceVnd, 0);
  if (required.length > p.maxItems)
    fail("ITEM_COUNT_INFEASIBLE", "Số nhóm bắt buộc vượt số món tối đa.");
  const lower = Math.max(p.minItems, required.length);
  if (required.length + optional.length < lower)
    fail(
      "ITEM_COUNT_INFEASIBLE",
      "Không đủ nhóm sản phẩm để đạt số món tối thiểu.",
      { availableGroups: required.length + optional.length },
    );
  const minimumRequiredBudgetVnd = minCost([
    ...required,
    ...optional.slice(0, lower - required.length),
  ]);
  if (minimumRequiredBudgetVnd > p.budgetVnd)
    fail(
      "BUDGET_INFEASIBLE",
      "Ngân sách chưa đủ cho số món và nhóm bắt buộc.",
      { minimumRequiredBudgetVnd },
    );
  let maxCount = required.length,
    cost = minCost(required);
  for (const n of optional) {
    if (maxCount >= p.maxItems || cost + n.products[0].priceVnd > p.budgetVnd)
      break;
    cost += n.products[0].priceVnd;
    maxCount++;
  }
  const minCount = p.shoppingPreference === "more" ? maxCount : lower;
  const pool = [],
    keys = new Set();
  function add(items) {
    const productIds = items.map((x) => x.id).sort();
    const key = productIds.join("|");
    if (keys.has(key)) return;
    const b = { id: `bundle_${pool.length + 1}`, productIds };
    b.totalVnd = validateBundle(b, needs, products, p);
    keys.add(key);
    pool.push(b);
  }
  // Certified feasible cheapest seed for every allowed count, including maximum-count policy.
  for (let count = minCount; count <= maxCount; count++)
    add(
      [...required, ...optional.slice(0, count - required.length)].map(
        (n) => n.products[0],
      ),
    );
  let attempts = 0;
  for (
    ;
    attempts < maxAttempts && performance.now() - start < timeLimitMs;
    attempts++
  ) {
    const count = minCount + Math.floor(random() * (maxCount - minCount + 1));
    let selected = [...required, ...optional.slice(0, count - required.length)];
    // Change optional groups while retaining exact minimum-cost feasibility.
    for (let k = 0; k < optional.length; k++) {
      const next = optional[Math.floor(random() * optional.length)],
        idx =
          required.length +
          Math.floor(random() * Math.max(1, count - required.length));
      if (idx >= selected.length || selected.some((n) => n.id === next.id))
        continue;
      const copy = [...selected];
      copy[idx] = next;
      if (minCost(copy) <= p.budgetVnd) selected = copy;
    }
    selected = selected
      .map((n) => ({ n, r: random() }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.n);
    let spent = 0,
      remaining = minCost(selected);
    const items = [];
    for (const n of selected) {
      remaining -= n.products[0].priceVnd;
      const eligible = n.products.filter(
        (x) => x.priceVnd <= p.budgetVnd - spent - remaining,
      );
      const roll = random();
      const bias = attempts % 3;
      const index =
        bias === 0
          ? Math.floor(roll * roll * eligible.length)
          : bias === 1
            ? Math.floor(Math.sqrt(roll) * eligible.length)
            : Math.floor(roll * eligible.length);
      const item = eligible[Math.min(index, eligible.length - 1)];
      items.push(item);
      spent += item.priceVnd;
    }
    add(items);
  }
  // Preserve low / high / medium-cost representatives, then farthest-first diversity.
  pool.sort((a, b) => a.totalVnd - b.totalVnd);
  const result = [];
  const take = (b) => {
    if (b && !result.includes(b)) result.push(b);
  };
  take(pool[0]);
  take(pool.at(-1));
  take(pool[Math.floor(pool.length / 2)]);
  while (result.length < Math.min(10, pool.length)) {
    const candidate = pool
      .filter((b) => !result.includes(b))
      .map((b) => ({ b, d: Math.min(...result.map((a) => diversity(a, b))) }))
      .sort((a, b) => b.d - a.d)[0];
    if (!candidate || candidate.d < 0.15) break;
    take(candidate.b);
  }
  return {
    pool, // All validated combinations for text reranking. Keep the diversity shortlist as fallback.
    bundles: result.map((b, i) => ({
      ...b,
      id: `bundle_${i + 1}`,
      label:
        i === 0
          ? "Tiết kiệm"
          : i === 1
            ? "Gần ngân sách"
            : i === 2
              ? "Cân bằng"
              : "Khám phá",
    })),
    stats: {
      attempts,
      poolSize: pool.length,
      elapsedMs: Math.round(performance.now() - start),
      minimumRequiredBudgetVnd,
      maxCount,
    },
  };
}
