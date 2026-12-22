import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { run } from '../src/ai/pipeline.js';
import { screen, shoppingQuery } from '../src/ai/screen.js';

test('repair generic query without converting desk lighting to a floor lamp', () => {
  assert.match(
    shoppingQuery({
      category: 'lamp',
      searchQuery: 'Đèn LED',
      targetDescription: 'Đèn đứng đọc sách',
    }),
    /đèn cây đứng đọc sách/,
  );
  assert.match(
    shoppingQuery({ category: 'lamp', searchQuery: 'đèn bàn' }),
    /^đèn bàn /,
  );
  assert.doesNotMatch(
    shoppingQuery({ category: 'table', searchQuery: 'https://example.com' }),
    /example/,
  );
});
test('missing verdict is not an implicit approval', async () => {
  await assert.rejects(
    screen(
      [{ id: 'a', needId: 'x' }],
      [{ id: 'x' }],
      async () => ({ data: { verdicts: {} } }),
      () => {},
      'initial',
    ),
    { code: 'AI_SELECTION_INVALID' },
  );
});
for (const mode of ['initial', 'recovery', 'budget', 'failed'])
  test('pipeline trace ' + mode, async (t) => {
    const cwd = process.cwd(),
      original = global.fetch;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-qa-'));
    const env = { ...process.env };
    process.chdir(tmp);
    t.after(() => {
      process.chdir(cwd);
      global.fetch = original;
      for (const k of [
        'NESTDECOR_LOG',
        'NESTDECOR_BUDGET_SEARCH',
        'NESTDECOR_REFINE_ANCHORS',
      ])
        if (env[k] === undefined) delete process.env[k];
        else process.env[k] = env[k];
      fs.rmSync(tmp, { recursive: true, force: true });
    });
    process.env.NESTDECOR_LOG = '1';
    process.env.NESTDECOR_BUDGET_SEARCH = '1';
    process.env.NESTDECOR_REFINE_ANCHORS = '0';
    const bad = 'Ghế đẩu dùng để sửa xe';
    function row(id, title, price) {
      return {
        product_id: id,
        title,
        price: price + ' ₫',
        extracted_price: price,
        source: 'https://hidden.example/ PRIVATE_SERP',
        product_link: 'https://store.example/' + id,
        thumbnail: 'https://store.example/img',
      };
    }
    const queries = [];
    let selected;
    global.fetch = async (url, opts) => {
      if (String(url).includes('serpapi.com')) {
        queries.push(new URL(url).searchParams.get('q'));
        const list = [row('bad', bad, 50000), row('m', 'Đèn pin', 40000)];
        if (mode === 'budget' && queries.length === 1)
          list.push(row('big', 'Ghế bành da', 1500000));
        if (mode === 'initial' || queries.length > 1)
          list.push(row('good', 'Ghế bành nỉ đọc sách', 300000));
        return Response.json({ shopping_results: list });
      }
      const body = JSON.parse(opts.body),
        props = body.generationConfig.responseJsonSchema.properties;
      const parts = body.contents[0].parts,
        prompt = parts[0].text;
      let data;
      if (props.needs) {
        data = {
          verdict: 'OK',
          roomSummary: 'PRIVATE_ROOM',
          observation: {
            style: 'minimalism',
            palette: ['#ffffff'],
            lightLevel: 'normal',
            detectedObjects: [],
            quality: { brightness: 0.7, sharpness: 0.8 },
          },
          needs: [
            {
              id: 'chair',
              category: 'chair',
              priority: 'required',
              action: 'add',
              reason: 'Đọc sách',
              searchQuery: 'ghế bành ' + mode,
              targetDescription: 'Ghế đọc sách',
            },
          ],
        };
      } else if (props.verdicts) {
        assert.equal(parts.length, 1);
        const items = JSON.parse(prompt.split('\n').at(-1)).flatMap(
          (g) => g.listings,
        );
        data = {
          verdicts: Object.fromEntries(
            items.map((p) => [p.id, p.title === bad ? 'WRONG_USE' : 'KEEP']),
          ),
        };
        if (mode === 'failed')
          return new Response('PRIVATE_GEMINI', { status: 429 });
      } else {
        selected = JSON.parse(prompt.split('Input: ')[1]);
        data = {
          selectedBundleId: selected.bundles[0].id,
          summary: 'Ghế',
          placements: [],
          rejectedProductIds: [],
        };
      }
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }],
      });
    };
    const photo = await sharp({
      create: { width: 20, height: 20, channels: 3, background: 'white' },
    })
      .jpeg()
      .toBuffer();
    const task = run(
      photo,
      {
        budgetVnd: 500000,
        minItems: 1,
        maxItems: 1,
        style: 'auto',
        keepItems: [],
        replaceItems: [],
        addItems: [],
        prompt: 'PRIVATE_PROMPT',
      },
      () => {},
      {
        geminiKey: 'PRIVATE_GEMINI',
        serpKey: 'PRIVATE_SERP',
        geminiModel: 'mock',
        jobId: 'test-' + mode,
      },
    );
    if (mode === 'failed') await assert.rejects(task, { code: 'RATE_LIMITED' });
    else {
      const { plan } = await task;
      assert.equal(plan.totalVnd, 300000);
      assert.ok(!selected.products.some((p) => p.title === bad));
      assert.ok(!plan.items[0].alternatives.some((p) => p.title === bad));
      assert.equal(queries.length, mode === 'initial' ? 1 : 2);
    }
    const text = fs.readFileSync(
      path.join('logs', fs.readdirSync('logs')[0]),
      'utf8',
    );
    assert.doesNotMatch(text, /PRIVATE_|hidden.example|photoBase64|inlineData/);
    const view = execFileSync(
      process.execPath,
      [path.join(cwd, 'scripts/plan-log.js')],
      { encoding: 'utf8' },
    );
    assert.ok(view.includes(mode === 'failed' ? 'RATE_LIMITED' : '300.000 đ'));
    const lines = text
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s));
    assert.equal(lines.at(-1).event, mode === 'failed' ? 'failed' : 'done');
    assert.equal(lines.find((r) => r.event === 'query').sent, queries[0]);
    if (mode !== 'failed') {
      assert.ok(
        lines.some((r) => r.event === 'screen.result' && r.pass === mode),
      );
      assert.ok(text.includes('WRONG_USE') && text.includes('wrong_category'));
      assert.ok(
        lines.findIndex((r) => r.event === 'screen.result') <
          lines.findIndex((r) => r.event === 'optimizer.result'),
      );
    } else assert.equal(lines.at(-1).http, 429);
  });
