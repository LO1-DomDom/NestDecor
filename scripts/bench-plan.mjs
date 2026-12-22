import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import parse from './plan-options.js';
import live from '../src/liveAnalysis.js';
import { prepare, finish } from '../src/ai/pipeline.js';
import { createProviders } from '../src/ai/providers.js';
import { traceJob, failure } from '../src/ai/trace.js';

const reading =
  'Thiết kế phòng khách nhỏ cho một người, có góc đọc sách cạnh cửa sổ. Ưu tiên ghế bành, bàn trà nhỏ, thảm trải sàn, đèn đứng và cây xanh. Tông màu trắng, be và gỗ tự nhiên. Chỉ chọn nội thất sử dụng trong nhà, không chọn phụ kiện thay thế hoặc đồ cắm trại. Bố trí thông thoáng, không che cửa sổ.';
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
function report(results, model) {
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'NestDecor-bench-')),
    'report.html',
  );
  fs.writeFileSync(
    file,
    `<!DOCTYPE html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>NestDecor • So sánh</title>
 <style>body{background:#f5f6f1;color:#193732;font:16px/1.5 system-ui;max-width:1280px;margin:4% auto;padding:0 2%}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:18px}section{background:white;padding:20px;border-radius:18px}h2{margin:0;color:#10634e}b{font-size:21px}article{border-top:1px solid #d5ded9;display:flex;gap:12px;padding:14px 0;font-size:14px}img{object-fit:contain;width:88px;height:88px}small{color:#536863}strong{display:block;color:#14664a}</style>
 <h1>NestDecor · So sánh ba cách lọc</h1><p>${esc(model)} · Cùng một ảnh phòng và kết quả tìm kiếm. Thời gian và token bên dưới chỉ tính từ bước lọc. Giá chưa gồm vận chuyển.</p>
 <main>${results
   .map(
     ({
       row,
       items,
     }) => `<section><h2>${row.mode} · ${row.mode === 'A' ? 'Văn bản' : row.mode === 'B' ? 'Ảnh, 10 món/nhóm' : 'Ảnh, 40 món/nhóm'}</h2>
 <p><b>${row.error ? esc(row.error) : row.VND.toLocaleString('vi-VN') + ' ₫'}</b><br>${row.kept}/${row.n} món qua lọc · ${row.img} ảnh ở bước lọc<br>${row.seconds} s · ${row.input} token vào · ${row.output} token ra<br><small>${row.markers} vị trí · ${row.veto} lượt loại khi chọn gói</small></p>
 ${items.map((p) => `<article>${p.img ? '<img alt="" src="data:image/jpeg;base64,' + p.img + '">' : ''}<div><strong>${p.priceVnd.toLocaleString('vi-VN')} ₫</strong>${esc(p.title)}<br><small>${esc(p.hint)}</small></div></article>`).join('')}</section>`,
   )
   .join(
     '',
   )}</main><p>Đối chiếu công dụng, phong cách và các món bị bỏ sót. Số món được giữ không đo độ chính xác.</p></html>`,
  );
  return file;
}
export async function benchmark(args) {
  if (!args.includes('--consent'))
    throw Error('Cần --consent để gửi ảnh tới Gemini.');
  if (!args.includes('--prompt')) args = [...args, '--prompt', reading];
  const { file, fields } = parse(args);
  const config = {
    geminiModel: live.resolveModel(),
    geminiKey: process.env.GEMINI_API_KEY,
    serpKey: process.env.SERPAPI_API_KEY,
  };
  if (
    process.env.PROVIDER_MODE !== 'live' ||
    !config.geminiKey ||
    !config.serpKey
  )
    throw Error('Kiểm tra PROVIDER_MODE=live và hai API key trong .env.');
  if (fs.statSync(file).size > 3 * 1024 * 1024)
    throw Error('Ảnh tối đa 3 MiB.');
  const photo = fs.readFileSync(file);
  const options = {
    ...fields,
    budgetVnd: +fields.budgetVnd,
    minItems: +fields.minItems,
    maxItems: +fields.maxItems,
    keepItems: [],
    replaceItems: [],
    addItems: [],
  };
  const previous = process.env.NESTDECOR_REFINE_ANCHORS;
  process.env.NESTDECOR_REFINE_ANCHORS = '0';
  try {
    const cache = new Map(),
      store = {
        cacheGet: (k) => cache.get(k),
        cachePut: (k, v) => cache.set(k, v),
      };
    const write = traceJob({ ...config, jobId: 'benchmark' });
    let mode = 'shared',
      events = [];
    const log = (event, data) => {
      write(event, { ...data, mode });
      events.push({ event, ...data });
    };
    const start = Date.now();
    log('start', { model: config.geminiModel });
    console.log(
      'Gemini:',
      config.geminiModel,
      '| Dùng chung ảnh phòng và tìm kiếm...',
    );
    const source = await prepare(
      photo,
      options,
      () => {},
      createProviders({ ...config, limit: 40, log }, store),
      false,
      log,
    );
    if (source.firstSearchError) throw source.firstSearchError;
    const elapsed = Date.now() - start;
    const shared = events.find((e) => e.event === 'gemini.end');
    console.log(
      'Chung:',
      elapsed + ' ms |',
      cache.size,
      'SerpAPI |',
      shared?.inputTokens,
      'token vào |',
      shared?.outputTokens,
      'token ra',
    );
    const results = [];
    for (mode of ['A', 'B', 'C']) {
      events = [];
      const thumbnails = new Map();
      const providers = createProviders(
        { ...config, log, visual: mode !== 'A', thumbnails },
        store,
      );
      const products = source.analysis.needs.flatMap((n) =>
        source.products
          .filter((p) => p.needId === n.id)
          .slice(0, mode === 'C' ? 40 : 10),
      );
      console.log(mode, '•', products.length, 'ứng viên');
      const t = Date.now();
      let plan, error;
      try {
        ({ plan } = await finish(
          { ...source, products },
          () => {},
          providers,
          false,
          log,
        ));
      } catch (e) {
        error = e.code || e.name;
        log('failed', failure(e));
      }
      const calls = events.filter((e) => e.event === 'gemini.end');
      const sum = (key, arr = calls) =>
        arr.reduce((s, x) => s + (x[key] || 0), 0);
      const screens = calls.filter((e) => e.kind === 'screen');
      const row = {
        mode,
        n: products.length,
        img: sum('images', screens),
        kept: events
          .flatMap((e) => e.decisions || [])
          .filter((d) => d.verdict === 'KEEP').length,
        calls: calls.length,
        seconds: (Date.now() - t) / 1000,
        input: sum('inputTokens'),
        output: sum('outputTokens'),
        screenInput: sum('inputTokens', screens),
        imageTokens: screens.some((e) => e.imageTokens != null)
          ? sum('imageTokens', screens)
          : '-',
        veto: events.flatMap((e) => e.rejectedIds || []).length,
        VND: plan?.totalVnd || 0,
        markers:
          plan?.items.filter((i) => i.placement.status === 'suggested')
            .length || 0,
        error: error || '',
      };
      const items = [];
      for (const p of plan?.items || []) {
        const thumb = await thumbnails.get(p.imageUrl);
        items.push({
          id: p.id,
          title: p.title,
          priceVnd: p.priceVnd,
          hint: p.placement.placementHint,
          img: thumb?.inlineData.data,
        });
      }
      results.push({ row, items });
      log('benchmark.result', {
        ...row,
        items: items.map(({ id, title, priceVnd }) => ({
          id,
          title,
          priceVnd,
        })),
      });
      if (error === 'RATE_LIMITED') {
        console.warn('Dừng vì giới hạn API.');
        break;
      }
    }
    console.table(results.map((r) => r.row));
    const html = report(results, config.geminiModel);
    console.log('Report:', html);
    return { html, results };
  } catch (err) {
    write('benchmark.failed', failure(err));
    throw err;
  } finally {
    if (previous === undefined) delete process.env.NESTDECOR_REFINE_ANCHORS;
    else process.env.NESTDECOR_REFINE_ANCHORS = previous;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  benchmark(process.argv.slice(2))
    .then(({ results }) => {
      if (results.length < 3 || results.some((r) => r.row.error))
        process.exitCode = 1;
    })
    .catch((e) => {
      console.error(
        e.code || e.rejection || e.name,
        e.details?.status || '',
        e.constructor === Error && !e.code ? e.message : '',
      );
      process.exitCode = 1;
    });
}
