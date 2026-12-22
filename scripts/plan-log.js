// Read-only local viewer: node scripts/plan-log.js [logs/plan-....log]
const fs = require('node:fs');
const path = require('node:path');
function latest() {
  if (!fs.existsSync('logs')) return;
  const last = fs
    .readdirSync('logs')
    .filter((x) => /^plan-.*\.log$/.test(x))
    .sort()
    .pop();
  return last && path.join('logs', last);
}
const file = process.argv[2] || latest();
if (!file || !fs.existsSync(file)) {
  console.error(
    'Chưa có log. Bật NESTDECOR_LOG=1 và tạo phương án ở chế độ live.',
  );
  process.exit(1);
}
console.log(file);
const names = new Map();
const money = (v) => (v == null ? '?' : v.toLocaleString('vi-VN') + ' đ');
const show = (...args) =>
  console.log(args.join(' ').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' '));
for (const line of fs
  .readFileSync(file, 'utf8')
  .split(/\r?\n/)
  .filter(Boolean)) {
  let r;
  try {
    r = JSON.parse(line);
  } catch {
    console.warn('Dòng log chưa hoàn chỉnh.');
    continue;
  }
  const { time, ms, event, ...extra } = r;
  const mark = '[' + (ms / 1000).toFixed(2) + 's] ' + event;
  switch (event) {
    case 'iter.round':
      show(
        mark,
        'Lượt',
        r.round,
        r.category,
        '·',
        r.candidates.length,
        'ứng viên · còn',
        money(r.remainingVnd),
      );
      break;
    case 'iter.decision':
      show(
        mark,
        r.id ? names.get(r.id) || r.id : 'Bỏ qua ' + r.category,
        r.id ? money(r.priceVnd) : '',
        r.reason,
        '· Còn',
        money(r.remainingVnd),
        '· Trượt liên tiếp',
        r.misses,
      );
      break;
    case 'iter.locked':
      show(mark, r.stop, '· Chốt', r.ids.length, 'món', money(r.totalVnd));
      break;
    case 'quality.scores':
      show(mark, r.rows.length, 'món, thiếu hoặc lỗi', r.invalid);
      for (const x of r.rows)
        show(
          ' ',
          x.saleUnit ?? '',
          x.rawScore != null && x.rawScore !== x.score
            ? x.rawScore + ' → ' + x.score
            : (x.score ?? '?'),
          x.id,
          names.get(x.id),
          x.reason,
        );
      break;
    case 'query':
      show(mark, r.category, r.original, '=>', r.sent);
      break;
    case 'search.result':
      show(
        mark,
        r.pass,
        r.category,
        r.query,
        r.cacheHit ? '(cache)' : '(SerpAPI)',
        r.accepted + '/' + r.examined + ' hợp lệ, tổng trả về ' + r.returned,
      );
      for (const row of r.rows) {
        if (row.id) names.set(row.id, row.title);
        show(
          '   #' + row.rank,
          row.result,
          row.id || '-',
          row.price,
          row.title,
        );
      }
      break;
    case 'screen.result':
    case 'screen.reuse':
      show(mark, r.pass);
      for (const d of r.decisions)
        show(
          '   ',
          d.verdict || (d.keep ? 'KEEP' : 'REJECT'),
          d.id,
          d.shortName || names.get(d.id),
          d.source || '',
        );
      break;
    case 'rerank.pool':
      show(mark, r.count, 'tổ hợp hợp lệ trước khi chọn theo ảnh');
      break;
    case 'rerank.top':
      show(mark);
      for (const b of r.selected)
        show(
          '  ',
          b.id,
          '=>',
          b.bundle,
          money(b.totalVnd),
          b.names.join(' | '),
        );
      break;
    case 'optimizer.result':
    case 'optimizer.rebuild':
      show(
        mark,
        'Giá tối thiểu',
        money(r.stats.minimumRequiredBudgetVnd),
        '|',
        r.stats.poolSize,
        'tổ hợp',
      );
      for (const b of r.bundles)
        show('   ', b.id, money(b.totalVnd), b.productIds.join(' '));
      break;
    case 'done':
      show(mark, r.selectedBundleId, money(r.totalVnd));
      for (const i of r.items)
        show('   ', i.id, money(i.priceVnd), i.title, i.status, i.x, i.y);
      break;
    default:
      show(mark, JSON.stringify(extra));
  }
}
