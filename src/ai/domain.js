import { z } from "zod";
export class AppError extends Error {
  constructor(code, message, status = 400, details = {}) {
    super(message);
    Object.assign(this, { code, status, details });
  }
}
export const fail = (code, message, details = {}, status = 400) => {
  throw new AppError(code, message, status, details);
};
export const categoryLabels = {
  lamp: "Đèn",
  chair: "Ghế",
  rug: "Thảm",
  shelf: "Kệ sách",
  plant: "Cây trang trí",
  curtain: "Rèm",
  art: "Tranh",
  storage: "Hộp lưu trữ",
  cushion: "Gối tựa",
  table: "Bàn",
  mirror: "Gương",
  clock: "Đồng hồ",
};
export const categories = Object.keys(categoryLabels);
const cat = z.enum(categories);
export const preferencesSchema = z
  .object({
    budgetVnd: z.number().int().min(10000).max(1000000000),
    minItems: z.number().int().min(1).max(12),
    maxItems: z.number().int().min(1).max(12),
    style: z.string().trim().min(1).max(80),
    shoppingPreference: z.enum(["more", "balanced", "fit"]),
    prompt: z.string().max(2000).default(""),
    required: z.array(cat).max(12).default([]),
    excluded: z.array(cat).max(12).default([]),
    keep: z.array(cat).max(12).default([]),
    replace: z.array(cat).max(12).default([]),
  })
  .superRefine((p, c) => {
    const required = [...new Set([...p.required, ...p.replace])];
    if (p.minItems > p.maxItems)
      c.addIssue({
        code: "custom",
        message: "Số món tối thiểu phải ≤ tối đa.",
      });
    if (required.length > p.maxItems)
      c.addIssue({
        code: "custom",
        message: "Số nhóm bắt buộc vượt số món tối đa.",
      });
    if (required.some((x) => p.excluded.includes(x) || p.keep.includes(x)))
      c.addIssue({
        code: "custom",
        message: "Một nhóm vừa giữ/loại trừ vừa bắt buộc mua/thay.",
      });
  });
export const needSchema = z.object({
  id: z.string().min(1).max(80),
  category: cat,
  searchQuery: z.string().min(2).max(180),
  priority: z.enum(["required", "optional"]),
  action: z.enum(["add", "replace"]),
  reason: z.string().max(500),
  targetDescription: z.string().max(300).optional(),
});
export const analysisSchema = z.object({
  roomSummary: z.string().min(1).max(1600),
  needs: z.array(needSchema).min(1).max(12),
});
export const selectionSchema = z.object({
  selectedBundleId: z.string().nullable(),
  summary: z.string().max(1800),
  placements: z
    .array(
      z.object({
        productId: z.string(),
        anchorX: z.number().min(0).max(1).nullable(),
        anchorY: z.number().min(0).max(1).nullable(),
        placementHint: z.string().max(400),
        reason: z.string().max(500),
        status: z.enum(["suggested", "uncertain"]),
      }),
    )
    .max(12),
});
export function enforceAnalysis(raw, p) {
  const a = analysisSchema.parse(raw);
  const ids = new Set(),
    cats = new Set();
  a.needs = a.needs.filter(
    (n) => !p.excluded.includes(n.category) && !p.keep.includes(n.category),
  );
  for (const n of a.needs) {
    if (ids.has(n.id) || cats.has(n.category))
      fail("ROOM_ANALYSIS_FAILED", "AI trả nhóm nhu cầu trùng lặp.");
    ids.add(n.id);
    cats.add(n.category);
    if (p.required.includes(n.category) || p.replace.includes(n.category))
      n.priority = "required";
    if (p.replace.includes(n.category)) n.action = "replace";
  }
  for (const c of new Set([...p.required, ...p.replace]))
    if (!cats.has(c))
      a.needs.push({
        id: `required_${c}`,
        category: c,
        searchQuery: `${categoryLabels[c]} ${p.style}`,
        priority: "required",
        action: p.replace.includes(c) ? "replace" : "add",
        reason: "Yêu cầu bắt buộc đã xác nhận.",
      });
  return a;
}
export function validateBundle(bundle, needs, products, p) {
  const items = bundle.productIds.map((id) =>
    products.find((v) => v.id === id),
  );
  if (items.some((x) => !x) || new Set(bundle.productIds).size !== items.length)
    fail("INVALID_BUNDLE", "Sản phẩm không hợp lệ.");
  if (new Set(items.map((x) => x.needId)).size !== items.length)
    fail("INVALID_BUNDLE", "Trùng nhóm nhu cầu.");
  const groups = new Set(items.map((x) => x.needId));
  if (needs.some((n) => n.priority === "required" && !groups.has(n.id)))
    fail("INVALID_BUNDLE", "Thiếu nhóm bắt buộc.");
  if (items.length < p.minItems || items.length > p.maxItems)
    fail("INVALID_BUNDLE", "Số món ngoài khoảng đã xác nhận.");
  const total = items.reduce((s, x) => s + x.priceVnd, 0);
  if (
    items.some((x) => !Number.isSafeInteger(x.priceVnd) || x.priceVnd <= 0) ||
    total > p.budgetVnd
  )
    fail("INVALID_BUNDLE", "Giá hoặc ngân sách không hợp lệ.");
  return total;
}
export function validateSelection(raw, bundles, products) {
  const v = selectionSchema.parse(raw);
  if (v.selectedBundleId === null)
    fail(
      "NO_SUITABLE_BUNDLE",
      "AI chưa tìm thấy phương án phù hợp. Hãy điều chỉnh phong cách hoặc yêu cầu.",
    );
  const b = bundles.find((x) => x.id === v.selectedBundleId);
  if (!b) fail("AI_SELECTION_INVALID", "AI chọn phương án không tồn tại.");
  const seen = new Set();
  for (const x of v.placements) {
    if (!b.productIds.includes(x.productId) || seen.has(x.productId))
      fail(
        "AI_SELECTION_INVALID",
        "AI trả sản phẩm ngoài phương án hoặc trùng vị trí.",
      );
    seen.add(x.productId);
    if (x.status === "suggested" && (x.anchorX === null || x.anchorY === null))
      fail("AI_SELECTION_INVALID", "Vị trí gợi ý thiếu tọa độ.");
    if (x.status === "uncertain") {
      x.anchorX = null;
      x.anchorY = null;
    }
  }
  for (const id of b.productIds)
    if (!seen.has(id))
      v.placements.push({
        productId: id,
        anchorX: null,
        anchorY: null,
        status: "uncertain",
        placementHint: "Chưa xác định được vị trí đáng tin cậy.",
        reason: "Cần tự kiểm tra kích thước và khoảng trống.",
      });
  return v;
}
