import sharp from 'sharp';
import { z } from 'zod';
import { preferencesSchema, validateAnalysis, fail } from './domain.js';

export function preferences(fields) {
  const {
    budgetVnd,
    minItems,
    maxItems,
    style,
    prompt,
    keepItems,
    excludeItems,
    replaceItems,
    addItems,
  } = fields;
  const descriptions = (values = []) => [...new Set(values.map(s => s.trim()).filter(Boolean))];
  const keep = descriptions(keepItems);
  const excluded = descriptions(excludeItems);
  const replace = descriptions(replaceItems);
  const required = descriptions(addItems);
  const p = preferencesSchema.safeParse({
    budgetVnd,
    minItems,
    maxItems,
    style,
    prompt,
    excluded,
    keep,
    replace,
    required,
  });
  if (!p.success)
    fail('INVALID_PREFERENCES', 'Kiểm tra số món và yêu cầu mua sắm.');
  return p.data;
}

const confirmedSchema = z.object({
  detectedObjects: z.array(z.object({
    id: z.string().min(1).max(80),
    label: z.string().trim().min(1).max(100),
  })).max(40),
}).refine(o => new Set(o.detectedObjects.map(x => x.id)).size === o.detectedObjects.length);

export async function prepareRoom(photo) {
  try {
    const jpeg = await sharp(photo, { limitInputPixels: 50000000 })
      .rotate()
      .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { photoBase64: jpeg.toString('base64') };
  } catch {
    fail('INVALID_IMAGE', 'Không đọc được ảnh. Hãy chọn ảnh khác.');
  }
}

export async function analyzeRoom(photo, fields, providers, log) {
  const prefs = preferences(fields);
  const room = { ...await prepareRoom(photo), preferences: prefs };
  log('preferences', { min: prefs.minItems, max: prefs.maxItems, budgetVnd: prefs.budgetVnd,
    required: prefs.required, keep: prefs.keep, excluded: prefs.excluded, replace: prefs.replace });
  let confirmed;
  if (fields.phase === 'needs' || fields.phase === 'plan') {
    const parsed = confirmedSchema.safeParse(fields.context);
    if (!parsed.success) fail('INVALID_PREFERENCES', 'Danh sách đồ hiện có không hợp lệ.');
    confirmed = parsed.data;
  }
  if (fields.phase === 'plan') {
    let analysis;
    try { analysis = validateAnalysis(fields.context); }
    catch { fail('INVALID_PREFERENCES', 'Nhu cầu đã xác nhận không hợp lệ.'); }
    return { room, prefs, analysis, observation: confirmed };
  }
  const { data: analysis, observation } = await providers.analyze(room, confirmed);
  return { room, prefs, analysis, observation };
}
