import { categories, categoryLabels, fail } from './domain.js';

// Preserve the first observation, existing IDs and every required category.
export async function completeNeeds(needs, prefs, analyze) {
  if (needs.length >= prefs.minItems) return;
  const blocked = new Set([
    ...prefs.keep,
    ...prefs.excluded,
    ...needs.map((n) => n.category),
  ]);
  if (
    categories.filter((c) => !blocked.has(c)).length + needs.length <
    prefs.minItems
  )
    return;
  const next = await analyze();
  for (const n of next.data.needs) {
    if (
      blocked.has(n.category) ||
      n.priority !== 'optional' ||
      n.action !== 'add'
    )
      continue;
    const id = 'extra_' + n.category;
    if (needs.some((old) => old.id === id)) continue;
    needs.push({ ...n, id });
    blocked.add(n.category);
    if (needs.length >= prefs.maxItems) break;
  }
}

export function insufficient(count, min, missing = []) {
  const hint = missing.length
    ? 'Chưa có kết quả phù hợp cho ' +
      missing.map((n) => categoryLabels[n.category]).join(', ') +
      '.'
    : 'Hãy cho phép thêm nhóm sản phẩm hoặc giảm số món tối thiểu.';
  fail(
    'ITEM_COUNT_INFEASIBLE',
    'Có ' + count + '/' + min + ' nhóm đạt yêu cầu. ' + hint,
    { availableGroups: count },
  );
}

export async function recoverGroups(
  needs,
  products,
  prefs,
  search,
  enabled,
  firstError,
) {
  const available = new Set(products.map((p) => p.needId));
  const missing = () => needs.filter((n) => !available.has(n.id));
  let attempts = 0;
  if (enabled) {
    const queue = missing().sort(
      (a, b) =>
        Number(b.priority === 'required') - Number(a.priority === 'required'),
    );
    for (const n of queue) {
      if (
        attempts >= 2 ||
        (available.size >= prefs.minItems && n.priority !== 'required')
      )
        break;
      // Preserve the original subtype. Remove only optional style words on a retry.
      const short = n.searchQuery
        .replace(
          /tối giản|hiện đại|bắc âu|vintage|màu be|màu trắng|phong cách/giu,
          '',
        )
        .replace(/\s+/g, ' ')
        .trim();
      const searchQuery =
        short && short !== n.searchQuery
          ? short
          : n.searchQuery.slice(0, 145) + ' nguyên bộ nội thất';
      attempts++;
      try {
        const rows = await search({ ...n, searchQuery });
        for (const p of rows) {
          if (
            p.needId !== n.id ||
            p.category !== n.category ||
            products.some((x) => x.id === p.id)
          )
            continue;
          products.push(p);
          available.add(n.id);
        }
      } catch (err) {
        if (
          err.screenFailure ||
          err.code === 'RATE_LIMITED' ||
          n.priority === 'required'
        )
          throw err;
        firstError ??= err;
      }
    }
  }
  if (available.size < prefs.minItems) {
    if (firstError) throw firstError;
    if (!missing().some((n) => n.priority === 'required'))
      insufficient(available.size, prefs.minItems, missing());
  }
}
