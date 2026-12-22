import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { benchmark } from '../scripts/bench-plan.mjs';

test('consent required before access', async () => {
  await assert.rejects(benchmark(['x.jpg']), /consent/);
});
test('A/B/C share one analysis and 5 searches, 50/50/200 reviewed', async (t) => {
  const prev = global.fetch,
    env = { ...process.env };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-test-'));
  t.after(() => {
    global.fetch = prev;
    process.env = env;
    fs.rmSync(root, { recursive: true, force: true });
  });
  Object.assign(process.env, {
    NESTDECOR_LOG: '0',
    PROVIDER_MODE: 'live',
    GEMINI_API_KEY: 'fake',
    SERPAPI_API_KEY: 'fake',
  });
  const jpeg = await sharp({
    create: { width: 10, height: 12, channels: 3, background: 'white' },
  })
    .jpeg()
    .toBuffer();
  const file = path.join(root, 'in.jpg');
  fs.writeFileSync(file, jpeg);
  const names = {
    chair: 'ghế bành',
    table: 'bàn trà',
    lamp: 'đèn cây đứng',
    rug: 'thảm trải sàn',
    plant: 'cây xanh',
  };
  let analyses = 0,
    searches = 0,
    selection = 0;
  const batches = [];
  global.fetch = async (url, opt) => {
    if (String(url).startsWith('https://encrypted-tbn0.gstatic.com/'))
      return new Response(jpeg);
    if (String(url).startsWith('https://serpapi.com/')) {
      searches++;
      const q = new URL(url).searchParams.get('q');
      return Response.json({
        shopping_results: Array.from({ length: 40 }, (_, i) => ({
          product_id: String(i),
          title: q + ' ' + i,
          price: '150.000 ₫',
          extracted_price: 150000,
          product_link:
            'https://example.org/' + encodeURIComponent(q) + '/' + i,
          thumbnail:
            'https://encrypted-tbn0.gstatic.com/' +
            encodeURIComponent(q) +
            '/' +
            i,
        })),
      });
    }
    const body = JSON.parse(opt.body),
      g = body.generationConfig,
      props = g.responseJsonSchema.properties;
    const parts = body.contents[0].parts;
    let data;
    if (props.needs) {
      analyses++;
      data = {
        verdict: 'OK',
        roomSummary: 'Phòng',
        observation: {
          style: 'minimalism',
          palette: ['#ffffff'],
          lightLevel: 'normal',
          detectedObjects: [],
          quality: { brightness: 0.7, sharpness: 0.8 },
        },
        needs: Object.entries(names).map(([id, title]) => ({
          id,
          category: id,
          priority: 'optional',
          action: 'add',
          reason: title,
          targetDescription: title,
          searchQuery: title + ' phòng khách nhỏ',
        })),
      };
    } else if (props.verdicts) {
      const count = parts.filter((p) => p.inlineData).length;
      assert.equal(
        g.mediaResolution,
        count ? 'MEDIA_RESOLUTION_LOW' : undefined,
      );
      batches.push(count);
      assert.ok(
        parts
          .slice(1)
          .every((p, i) =>
            i % 2
              ? p.inlineData
              : p.text === 'Thumbnail productId=P' + (1 + i / 2),
          ),
      );
      data = {
        verdicts: Object.fromEntries(
          props.verdicts.required.map((id) => [id, 'KEEP']),
        ),
      };
    } else if (props.selectedBundleIds) {
      assert.equal(parts.length, 1);
      data = {
        selectedBundleIds: Array.from({ length: 10 }, (_, i) => 'B' + (i + 1)),
      };
    } else {
      selection++;
      const b = JSON.parse(parts[0].text.split('Input: ')[1]).bundles[0];
      data = {
        selectedBundleId: b.id,
        summary: 'test',
        placements: [],
        rejectedProductIds: [],
        selectionBasis: 'STYLE',
      };
    }
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    });
  };
  const { html, results } = await benchmark([file, '--consent']);
  t.after(() =>
    fs.rmSync(path.dirname(html), { recursive: true, force: true }),
  );
  assert.deepEqual([analyses, searches, selection], [1, 5, 3]);
  assert.deepEqual(batches, [0, 50, 60, 60, 60, 20]);
  assert.deepEqual(
    results.map((r) => r.row.n),
    [50, 50, 200],
  );
  assert.ok(results.every((r) => r.items.length === 4 && r.row.VND === 600000));
  const s = fs.readFileSync(html, 'utf8');
  assert.ok(s.includes('data:image/jpeg;base64,') && !s.includes('fake'));
});
