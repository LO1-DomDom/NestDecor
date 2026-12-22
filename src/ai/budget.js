import { generateBundles } from './optimizer.js';
import { categoryLabels } from './domain.js';
import { channel } from 'node:diagnostics_channel';

const report = channel('nestdecor.budget');
const money = (n) => n.toLocaleString('vi-VN') + ' đ';

// Retry only explicit budget failures. Keep the original candidates and hard constraints.
export async function optimizeWithBudget(
  needs,
  products,
  prefs,
  search,
  expand = false,
  log = () => {},
) {
  const tried = new Set();
  let searchFailed = false;
  for (;;) {
    try {
      return generateBundles(needs, products, prefs);
    } catch (error) {
      if (error.code !== 'BUDGET_INFEASIBLE') throw error;
      const min = error.details.minimumRequiredBudgetVnd;
      const gap = min - prefs.budgetVnd;
      const rows = needs
        .map((need) => {
          const prices = products
            .filter((p) => p.needId === need.id)
            .map((p) => p.priceVnd);
          return { need, price: Math.min(...prices), count: prices.length };
        })
        .filter((row) => row.count > 0)
        .sort((a, b) => a.price - b.price);
      const required = rows.filter((x) => x.need.priority === 'required');
      const optional = rows.filter((x) => x.need.priority !== 'required');
      const needed = Math.max(0, prefs.minItems - required.length);
      const floor = [...required, ...optional.slice(0, needed)];
      const target = floor
        .slice()
        .sort((a, b) => b.price - a.price)
        .find((row) => !tried.has(row.need.id));
      const retry = expand && tried.size < 2 && target && !searchFailed;
      const message =
        'Giá thấp nhất trong kết quả đã lọc: ' +
        money(min) +
        '. Vượt ' +
        money(gap) +
        '.';
      error.message = message;
      error.details.detail = message;
      log('optimizer.budget', {
        min,
        gap,
        attempt: tried.size,
        next: retry ? target.need.category : null,
      });
      report.publish({
        message,
        attempt: tried.size,
        rows: floor.map(({ need, price, count }) => ({
          group: categoryLabels[need.category],
          required: need.priority === 'required',
          price,
          count,
        })),
        next: retry ? categoryLabels[target.need.category] : null,
        searchFailed,
      });
      if (!retry) throw error;
      const { need, price } = target;
      tried.add(need.id);
      // A target price guides the query only. The optimizer checks actual totals.
      const cap = Math.max(
        price - gap,
        Math.floor(prefs.budgetVnd / floor.length),
      );
      const query =
        need.searchQuery.slice(0, 120) +
        ' giá rẻ nguyên bộ dưới ' +
        cap +
        ' đồng';
      let extra;
      try {
        extra = await search({ ...need, searchQuery: query });
      } catch (err) {
        if (err.screenFailure || err.code === 'RATE_LIMITED') throw err;
        searchFailed = true;
        continue;
      }
      const seen = new Set(products.map((p) => p.id));
      for (const p of extra) {
        if (
          p.needId !== need.id ||
          seen.has(p.id) ||
          !Number.isSafeInteger(p.priceVnd) ||
          p.priceVnd <= 0
        )
          continue;
        seen.add(p.id);
        products.push(p);
      }
    }
  }
}
