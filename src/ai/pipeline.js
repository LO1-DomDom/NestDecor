import { completeNeeds, insufficient, recoverGroups } from './recover.js';
import { withAlternatives } from './alternatives.js';
import { planFacts } from './plan-facts.js';
import sharp from 'sharp';
import { createProviders } from './providers.js';
import { optimizeWithBudget } from './budget.js';
import {
  categories,
  preferencesSchema,
  validateBundle,
  fail,
} from './domain.js';

import { shoppingQuery } from './screen.js';
import { traceJob, failure } from './trace.js';
// Raw prompts and room photos stay out of the debug log.
const cache = new Map();
const store = {
  cacheGet(key) {
    const entry = cache.get(key);
    if (entry && Date.now() < entry.until) return entry.value;
    cache.delete(key);
  },
  cachePut(key, value) {
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(key, { value, until: Date.now() + 600000 });
  },
};
export function preferences(fields) {
  const {
    budgetVnd,
    minItems,
    maxItems,
    style,
    prompt,
    keepItems,
    replaceItems,
    addItems,
  } = fields;
  const mapped = (values) => [...new Set(values.map((s) => s.toLowerCase()))];
  const alias = (c) => (c === 'desk' ? 'table' : c);
  const keep = mapped(keepItems).map(alias),
    excluded = mapped(fields.excludeItems ?? []).map(alias);
  const requested = mapped(replaceItems);
  const replace = requested.map(alias).filter((c) => categories.includes(c)),
    required = mapped(addItems);
  if ([...required, ...replace].some((c) => !categories.includes(c)))
    fail('UNSUPPORTED_CATEGORY', 'Nhóm cần mua chưa được hỗ trợ.');
  if (
    [...required, ...replace].some(
      (c) => keep.includes(c) || excluded.includes(c),
    )
  )
    fail('INVALID_PREFERENCES', 'Không thể vừa giữ vừa mua cùng một nhóm.');
  if (minItems > 12) fail('ITEM_COUNT_INFEASIBLE', 'Tối đa 12 nhóm sản phẩm.');
  const p = preferencesSchema.safeParse({
    budgetVnd,
    minItems,
    maxItems: Math.min(12, maxItems),
    style,
    prompt,
    shoppingPreference: 'balanced',
    excluded: excluded.filter((c) => categories.includes(c)),
    keep: keep.filter((c) => categories.includes(c)),
    replace,
    required,
  });
  if (!p.success)
    fail('INVALID_PREFERENCES', 'Kiểm tra số món và nhóm sản phẩm.');
  return {
    ...p.data,
    keepExisting: keepItems,
    removeExisting: fields.excludeItems ?? [],
    replaceExisting: requested,
  };
}

export async function run(photo, fields, stage, config) {
  const log = traceJob(config);
  let current = 'analyzing',
    since = Date.now();
  const change = (next) => {
    log('stage', { from: current, to: next, durationMs: Date.now() - since });
    current = next;
    since = Date.now();
    stage(next);
  };
  log('start', {
    job: config.jobId,
    attempt: config.attempt,
    model: config.geminiModel,
    expand: process.env.NESTDECOR_BUDGET_SEARCH === '1',
    refine: process.env.NESTDECOR_REFINE_ANCHORS === '1',
  });
  try {
    const result = await build(photo, fields, change, { ...config, log });
    const { totalVnd, items, selectedBundleId, warnings } = result.plan;
    log('done', {
      totalVnd,
      selectedBundleId,
      warningCount: warnings.length,
      items: items.map((i) => ({
        id: i.id,
        category: i.category,
        title: i.title,
        priceVnd: i.priceVnd,
        status: i.placement.status,
        x: i.placement.anchorX,
        y: i.placement.anchorY,
        alternatives: i.alternatives.map((a) => a.id),
      })),
    });
    return result;
  } catch (e) {
    log('failed', {
      stage: current,
      durationMs: Date.now() - since,
      ...failure(e),
    });
    throw e;
  }
}

async function build(photo, fields, stage, config) {
  const mode = process.env.NESTDECOR_PLAN_MODE || 'A';
  const visual = ['B', 'C'].includes(mode);
  config.log('plan.mode', { mode: visual ? mode : 'A' });
  const providers = createProviders(
    { ...config, visual, limit: mode === 'C' ? 40 : 10 },
    store,
  );
  const expand = process.env.NESTDECOR_BUDGET_SEARCH === '1';
  const input = await prepare(
    photo,
    fields,
    stage,
    providers,
    expand,
    config.log,
  );
  return finish(input, stage, providers, expand, config.log);
}

export async function analyzeRoom(photo, fields, providers, log) {
  const prefs = preferences(fields);
  log('preferences', {
    min: prefs.minItems,
    max: prefs.maxItems,
    budgetVnd: prefs.budgetVnd,
    required: prefs.required,
    keep: prefs.keep,
    excluded: prefs.excluded,
    replace: prefs.replace,
  });
  let jpeg;
  try {
    jpeg = await sharp(photo, { limitInputPixels: 50000000 })
      .rotate()
      .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    fail('INVALID_IMAGE', 'Không đọc được ảnh. Hãy chọn ảnh khác.');
  }
  const room = { preferences: prefs, photoBase64: jpeg.toString('base64') };

  const { data: analysis, observation } = await providers.analyze(room);

  return { room, prefs, analysis, observation };
}

export async function prepare(photo, fields, stage, providers, expand, log) {
  const { room, prefs, analysis, observation } = await analyzeRoom(
    photo,
    fields,
    providers,
    log,
  );
  if (expand) {
    await completeNeeds(analysis.needs, prefs, () =>
      providers.analyze({
        ...room,
        preferences: {
          ...prefs,
          planningHint:
            'Giữ yêu cầu ban đầu. Đề xuất thêm nhóm optional phù hợp ngoài các nhóm đã có: ' +
            analysis.needs.map((n) => n.category).join(', ') +
            '. Không thêm nhóm trái yêu cầu.',
        },
      }),
    );
  }
  for (const need of analysis.needs) {
    const original = need.searchQuery;
    need.searchQuery =
      providers.quality && !/https?:|@|\d{8}|[;{}<>]|\bwww\./i.test(original)
        ? original.normalize('NFC').trim()
        : shoppingQuery(need);
    log('query', {
      category: need.category,
      priority: need.priority,
      original,
      sent: need.searchQuery,
    });
  }
  if (analysis.needs.length < prefs.minItems)
    insufficient(analysis.needs.length, prefs.minItems);
  stage('searching');
  let products = [],
    warnings = [];
  let firstSearchError;
  for (let i = 0; i < analysis.needs.length; i += 3) {
    const batch = await Promise.all(
      analysis.needs.slice(i, i + 3).map(async (n) => {
        try {
          return await providers.search(n);
        } catch (err) {
          firstSearchError ??= err;
          if (n.priority === 'required' || err.code === 'RATE_LIMITED')
            throw err;
          warnings.push('Không truy vấn được nhóm ' + n.category);
          return [];
        }
      }),
    );
    products.push(...batch.flat());
  }
  return {
    room,
    prefs,
    analysis,
    observation,
    products,
    warnings,
    firstSearchError,
  };
}

export async function finish(input, stage, providers, expand, log) {
  const { room, prefs, analysis, observation, firstSearchError } = input;
  const warnings = [...input.warnings];
  let products = [...input.products];
  const screenedSearch = async (n, pass) => {
    const extra = await providers.search(n, pass);
    try {
      return await providers.screen(extra, analysis.needs, pass);
    } catch (e) {
      e.screenFailure = true;
      throw e;
    }
  };
  products = await providers.screen(products, analysis.needs, 'initial');
  const counts = () =>
    analysis.needs.map((n) => {
      const matches = products.filter((p) => p.needId === n.id);
      return {
        category: n.category,
        count: matches.length,
        minVnd: matches.length
          ? Math.min(...matches.map((p) => p.priceVnd))
          : null,
      };
    });
  log('screen.groups', { groups: counts() });
  await recoverGroups(
    analysis.needs,
    products,
    prefs,
    (n) => screenedSearch(n, 'recovery'),
    expand,
    firstSearchError,
  );
  stage('optimizing');
  const optimization = await optimizeWithBudget(
    analysis.needs,
    products,
    prefs,
    (need) => screenedSearch(need, 'budget'),
    expand,
    log,
  );
  const { stats } = optimization;
  stage('evaluating');
  let bundles = await providers.shortlist(
    optimization,
    products,
    analysis,
    prefs,
  );
  log('optimizer.result', { groups: counts(), stats, bundles });
  let selection;
  for (let attempt = 0; attempt < 2; attempt++) {
    selection = await providers.select(room, analysis, products, bundles);
    const ids = new Set(selection.rejectedIds);
    const urls = new Set(
      products.filter((p) => ids.has(p.id)).map((p) => p.productUrl),
    );
    // Remove vetoed listings from both the plan and the swap menu.
    const blocked = (p) => ids.has(p.id) || urls.has(p.productUrl);
    const chosenIds = bundles.find(
      (b) => b.id === selection.data?.selectedBundleId,
    )?.productIds;
    const invalid =
      !chosenIds ||
      products.some((p) => chosenIds.includes(p.id) && blocked(p));
    for (let i = products.length - 1; i >= 0; i--) {
      if (blocked(products[i])) products.splice(i, 1);
    }
    if (!invalid) break;
    if (attempt === 1)
      fail(
        'NO_SUITABLE_BUNDLE',
        'Chưa tìm được bộ sản phẩm đúng công dụng. Hãy chỉnh yêu cầu.',
      );
    warnings.push('Đã loại sản phẩm sai công dụng và chọn lại phương án.');
    // Rebuild using only remaining listings. No new Shopping calls here.
    const rebuilt = await optimizeWithBudget(
      analysis.needs,
      products,
      prefs,
      null,
      false,
    );
    bundles = rebuilt.bundles;
    log('optimizer.rebuild', {
      groups: counts(),
      stats: rebuilt.stats,
      bundles,
    });
  }
  stage('validating');
  const { selectedBundleId, placements } = selection.data;
  const chosen = bundles.find((b) => b.id === selectedBundleId);
  const totalVnd = validateBundle(chosen, analysis.needs, products, prefs);
  const items = withAlternatives(chosen, products, placements);
  const facts = planFacts(items, counts(), totalVnd, prefs.budgetVnd);
  log('plan.facts', facts);
  return {
    ...observation,
    source: 'gemini',
    disclaimer:
      'Vị trí và chất lượng ảnh là ước lượng. Kiểm tra kích thước, giá và phí vận chuyển trước khi mua.',
    roomSummary: analysis.roomSummary,
    needs: analysis.needs,
    plan: {
      selectedBundleId,
      summary: facts.summary,
      totalVnd,
      budgetVnd: prefs.budgetVnd,
      items,
      warnings: [...warnings, ...selection.warnings],
    },
  };
}
