import { queryGuide } from './query.js';
import { failure } from './trace.js';
import { listingPrice } from './listing.js';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { fail, validateAnalysis } from './domain.js';
import { observationJson, observationScope, readObservation } from './observation.js';
const string = { type: 'string' };
const analysisJson = {
  type: 'object',
  properties: {
    ...observationJson,
    needs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: string,
          label: string,
          searchQuery: string,
          priority: { type: 'string', enum: ['required', 'optional'] },
          action: { type: 'string', enum: ['add', 'replace'] },
        },
        required: [
          'id',
          'label',
          'searchQuery',
          'priority',
          'action',
        ],
      },
    },
    design: string,
  },
  required: ['verdict', 'observation', 'needs', 'design'],
};

const needsJson = { type: 'object', properties: { needs: analysisJson.properties.needs, design: string }, required: ['needs', 'design'] };
const scanJson = { type: 'object', properties: observationJson, required: ['verdict', 'observation'] };

export function safeUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port)
      return null;
    if (
      u.hostname === 'localhost' ||
      u.hostname.endsWith('.local') ||
      u.hostname.endsWith('.internal') ||
      /^[\d.:\[\]]+$/.test(u.hostname)
    )
      return null;
    return u.href;
  } catch {
    return null;
  }
}

export function normalizeProducts(
  rows,
  need,
  audit = [],
  limit = 10,
  maxPrice = Infinity,
) {
  const seen = new Set(), out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const entry = {
      rank: audit.length + 1,
      title: String(row.title || '').slice(0, 250),
      price: String(row.price || ''),
      source: String(row.source || ''),
    };
    audit.push(entry);
    const price = listingPrice(row),
      url = safeUrl(row.product_link || row.link),
      imageUrl = safeUrl(row.thumbnail);
    if (!price || !url || !imageUrl || !row.title) {
      entry.result = !price
        ? 'invalid_price'
        : !url
          ? 'invalid_url'
          : !imageUrl
            ? 'missing_image'
            : 'missing_title';
      continue;
    }
    if (price > maxPrice) { entry.result = "over_budget"; continue; }
    const key = String(row.product_id || url);
    if (seen.has(key)) {
      entry.result = 'duplicate';
      continue;
    }
    seen.add(key);
    out.push({
      id: `p_${createHash('sha256')
        .update(need.id + key)
        .digest('hex')
        .slice(0, 18)}`,
      needId: need.id,
      needLabel: need.label,
      title: String(row.title).slice(0, 250),
      priceVnd: price,
      imageUrl,
      productUrl: url,
      source: String(row.source || 'Google Shopping'),
      snippet: String(row.snippet || '').slice(0, 600),
    });
    Object.assign(entry, {
      result: 'candidate',
      id: out.at(-1).id,
      priceVnd: price,
    });
    if (out.length >= limit) break;
  }
  return out;
}
async function jsonFetch(url, options = {}, timeout = 60000) {
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  });
  const service = String(url).startsWith('https://serpapi.com/')
    ? 'SerpAPI'
    : 'Gemini';
  const body = await response.json().catch(() => null);
  if (service === 'SerpAPI' && response.ok &&
      typeof body?.error === 'string' &&
      /^Google hasn['’]t returned any results for this query\.?$/i.test(body.error.trim())) {
    return { ...body, error: undefined, shopping_results: [] };
  }
  if (!response.ok || body?.error || !body) {
    const err = body?.error;
    const message = typeof err === 'string' ? err : err?.message;
    const status = response.status;
    const detail = [
      service,
      'HTTP ' + status,
      err?.status,
      err?.details?.[0]?.reason,
      message || (!body ? 'Non-JSON response' : ''),
    ]
      .filter(Boolean)
      .join(' ');
    fail(
      status === 429 ? 'RATE_LIMITED' : 'PROVIDER_ERROR',
      'Dịch vụ bên ngoài trả lỗi.',
      { detail, status },
      502,
    );
  }
  return body;
}
export function createProviders(config) {
  const searchCache = new Map();
  const thumbnails = new Map();
  async function loadThumb(p) {
    const u = new URL(p.imageUrl);
    if (
      !/^(encrypted-tbn\d*\.gstatic\.com|encrypted-tbn\d*\.google\.com|lh\d+\.googleusercontent\.com)$/.test(
        u.hostname,
      )
    )
      throw Error('host');
    const response = await fetch(u, {
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw Error('http');
    const reader = response.body.getReader(),
      chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1500000) {
        await reader.cancel();
        throw Error('size');
      }
      chunks.push(value);
    }
    let jpeg = await sharp(Buffer.concat(chunks), {
      limitInputPixels: 16000000,
    })
      .resize(160, 160, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 65 })
      .toBuffer();

    if (jpeg.length > 24000) {
      jpeg = await sharp(jpeg)
        .jpeg({ quality: 60 })
        .toBuffer();

      if (jpeg.length > 24000)
        throw new Error('thumbnail too large');
    }
    return {
      inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') },
    };
  }
  async function attach(items, parts) {
    const attached = new Set();
    // Bound concurrency without waiting for the slowest thumbnail of each batch.
    const images = new Array(items.length);
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const i = next++;
        const p = items[i];
        if (!thumbnails.has(p.imageUrl))
          thumbnails.set(
            p.imageUrl,
            loadThumb(p).catch(() => null),
          );
        images[i] = await thumbnails.get(p.imageUrl);
      }
    }
    await Promise.all(
      Array.from(
        { length: Math.min(items.length, 10) },
        worker,
      ),
    );
    items.forEach((p, i) => {
      if (images[i]) {
        attached.add(p.id);
        parts.push({ text: 'Thumbnail productId=' + p.id }, images[i]);
      }
    });
    return attached;
  }
  const log = config.log || (() => {});
  async function gemini(parts, schema, timeout = 60000) {
    const kind = schema.properties.selectedId
      ? 'pick'
      : schema.properties.placements
        ? 'placement'
        : schema.properties.needs
          ? 'analysis'
          : schema.properties.verdict ? 'observation' : 'query';
    const start = Date.now();
    log('gemini.start', { kind });
    try {
      const response = await requestGemini(parts, schema, timeout);
      log('gemini.end', {
        kind,
        durationMs: Date.now() - start,
        images: parts.filter((p) => p.inlineData).length,
        imageTokens: response.usage.promptTokensDetails?.find(
          (x) => x.modality === 'IMAGE',
        )?.tokenCount,
        totalTokens: response.usage.totalTokenCount,
        inputTokens: response.usage.promptTokenCount,
        outputTokens: response.usage.candidatesTokenCount,
      });
      return response;
    } catch (e) {
      log('gemini.error', {
        kind,
        durationMs: Date.now() - start,
        ...failure(e),
      });
      throw e;
    }
  }
  async function requestGemini(parts, schema, timeout) {
    if (!config.geminiKey)
      fail('PROVIDER_NOT_CONFIGURED', 'Chưa cấu hình GEMINI_API_KEY.', {}, 503);
    const response = await jsonFetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': config.geminiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            ...(parts.length > 1
              ? { mediaResolution: 'MEDIA_RESOLUTION_LOW' }
              : {}),
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
          },
        }),
      },
      timeout,
    );
    const text = response.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text || '')
      .join('');
    if (!text)
      fail(
        'PROVIDER_ERROR',
        'AI không trả nội dung.',
        {
          detail:
            'Gemini empty output: ' +
            (response.promptFeedback?.blockReason ||
              response.candidates?.[0]?.finishReason ||
              'unknown'),
        },
        502,
      );
    try {
      return { data: JSON.parse(text), usage: response.usageMetadata || {} };
    } catch {
      fail(
        'PROVIDER_ERROR',
        'AI trả JSON không hợp lệ.',
        {
          detail:
            'Gemini invalid JSON: ' + response.candidates?.[0]?.finishReason,
        },
        502,
      );
    }
  }
  const imagePart = (room) => ({
    inlineData: { mimeType: 'image/jpeg', data: room.photoBase64 },
  });
  return {
    gemini,
    attach,
    async observe(room) {
      const { data } = await gemini([
        { text: `Quan sát ảnh phòng. Nếu ảnh không hợp lệ trả verdict tương ứng và danh sách rỗng. Nếu OK, liệt kê tối đa 40 món với nhãn tiếng Việt ngắn gọn, phân biệt vật cùng loại theo vị trí. 
${observationScope}
Chưa đề xuất mua sắm.` },
        imagePart(room),
      ], scanJson);
      return readObservation(data);
    },
    async analyze(room, confirmed) {
      const prompt = `
Phân tích ảnh phòng và yêu cầu người dùng để lập kế hoạch mua sắm nội thất.

${confirmed ? '1. Dùng danh sách vật thể đã được người dùng xác nhận bên dưới, không nhận diện lại.' : `1. Quan sát:
- Nếu ảnh không hợp lệ, trả verdict tương ứng, observation.detectedObjects và needs rỗng, design là chuỗi rỗng.
- Nếu ảnh hợp lệ, trả verdict OK và liệt kê tối đa 40 món trong observation.detectedObjects.
- ${observationScope}
- Dùng label tiếng Việt ngắn gọn, phân biệt các vật thể giống nhau bằng vị trí nhìn thấy.`}

2. Thiết kế:
- Chọn phong cách theo style hoặc tự quyết định nếu auto.
- Mô tả định hướng thiết kế về công năng, kiểu dáng, màu sắc và vật liệu trong design (tối đa 800 ký tự).

3. Nhu cầu mua sắm:
- Sắp xếp needs theo thứ tự mua, từ quan trọng nhất đến ít quan trọng nhất.
- Mỗi need đại diện cho một sản phẩm hoàn chỉnh, có id duy nhất và label tiếng Việt mô tả công năng. Chỉ đề xuất món có thể mua và bố trí độc lập, không lập hạng mục xây dựng hoặc cải tạo kết cấu, bề mặt hay hệ thống cố định của phòng.
- Có thể đề xuất nhiều món cùng loại nếu chúng phục vụ công năng hoặc vị trí sử dụng khác nhau.
- Ưu tiên required, replace và các yêu cầu mua bắt buộc trong prompt với priority required; các món còn lại có priority optional.
- Giữ nguyên các món keep, không mua lại các món excluded, thay đúng các món replace.
- Không suy diễn yêu cầu đối với một vật thể thành yêu cầu đối với mọi vật thể cùng loại. Khi prompt mâu thuẫn với keep, replace hoặc excluded, ưu tiên lựa chọn đã xác nhận.
- Dùng action replace khi thay món hiện có, action add khi bổ sung món mới.
- Đề xuất đủ nhu cầu hữu ích cho maxItems, nếu có thể thêm hai nhu cầu dự phòng, tổng cộng không vượt quá 12.
- Chọn phân khúc khả thi với ngân sách, ưu tiên công năng và thẩm mỹ. Không thêm món vô ích chỉ để đủ số.
- Chưa xác định tọa độ bố trí.

4. Truy vấn:
- Viết searchQuery cho từng need để tìm sản phẩm trên Google Shopping.
- ${queryGuide}

Trả kết quả bằng tiếng Việt theo JSON schema, giữ nguyên các giá trị enum và kiểm tra toàn bộ yêu cầu trước khi trả kết quả.

Yêu cầu người dùng:
${JSON.stringify(room.preferences)}
${confirmed ? 'Đồ hiện có đã xác nhận: ' + JSON.stringify(confirmed) : ''}
`.trim();

      const r = await gemini(
        [{ text: prompt }, imagePart(room)],
        confirmed ? needsJson : analysisJson,
      );

      log('analysis.output', {
        verdict: r.data?.verdict,
        needs: Array.isArray(r.data?.needs)
          ? r.data.needs.slice(0, 12).map((n) => ({
              needId: n?.id,
              label: n?.label,
              priority: n?.priority,
              query: n?.searchQuery,
            }))
          : [],
      });

      const observation = confirmed ?? readObservation(r.data);

      const data = validateAnalysis(r.data);

      return { observation, data };
    },
    async search(need, pass = 'initial', limit = 40) {
      if (!config.serpKey)
        fail(
          'PROVIDER_NOT_CONFIGURED',
          'Chưa cấu hình SERPAPI_API_KEY.',
          {},
          503,
        );
      const maxPrice = need.maxPriceVnd;
      const key = `vn:${need.searchQuery}:${maxPrice ?? "all"}:${limit}`;
      let cached = searchCache.get(key);
      const start = Date.now();
      const meta = {
        pass,
        needId: need.id,
        label: need.label,
        query: need.searchQuery,
        cacheHit: !!cached,
      };
      log('search.start', meta);
      if (!cached) {
        const u = new URL('https://serpapi.com/search.json');
        Object.entries({
          engine: 'google_shopping',
          q: need.searchQuery,
          gl: 'vn',
          hl: 'vi',
          api_key: config.serpKey,
          num: limit,
          ...(Number.isFinite(maxPrice) ? { max_price: maxPrice } : {}),
        }).forEach(([k, v]) => u.searchParams.set(k, v));
        const data = await jsonFetch(u, {}, 5000).catch((e) => {
          log('search.error', {
            ...meta,
            durationMs: Date.now() - start,
            ...failure(e),
          });
          throw e;
        });
        cached = Array.isArray(data.shopping_results) ? data.shopping_results : [];
        searchCache.set(key, cached);
      }
      const rows = [];
      const result = normalizeProducts(
        cached,
        need,
        rows,
        limit,
        maxPrice,
      );
      log('search.result', {
        ...meta,
        durationMs: Date.now() - start,
        returned: cached.length,
        examined: rows.length,
        accepted: result.length,
        rows,
      });
      return result;
    },
  };
}
