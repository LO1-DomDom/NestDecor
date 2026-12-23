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
const description = z.string().trim().min(1).max(100);
export const preferencesSchema = z
  .object({
    budgetVnd: z.number().int().min(100000).max(1000000000),
    minItems: z.number().int().min(1).max(12),
    maxItems: z.number().int().min(1).max(12),
    style: z.string().trim().min(1).max(80),
    prompt: z.string().max(500).default(""),
    required: z.array(description).max(12).default([]),
    excluded: z.array(description).max(40).default([]),
    keep: z.array(description).max(40).default([]),
    replace: z.array(description).max(12).default([]),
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
        message: "Số món bắt buộc vượt số món tối đa.",
      });
    if (required.some((x) => p.excluded.includes(x) || p.keep.includes(x)))
      c.addIssue({
        code: "custom",
        message: "Một yêu cầu vừa giữ/loại trừ vừa bắt buộc mua/thay.",
      });
  });
export const needSchema = z.object({
  id: z.string().min(1).max(80),
  label: description,
  searchQuery: z.string().min(2).max(180),
  priority: z.enum(["required", "optional"]),
  action: z.enum(["add", "replace"]),
});
export const analysisSchema = z.object({
  design: z.string().min(1).max(800),
  needs: z.array(needSchema).min(1).max(12),
});

export function validateAnalysis(raw) {
  const a = analysisSchema.parse(raw);
  if (new Set(a.needs.map(n => n.id)).size !== a.needs.length)
    fail("ROOM_ANALYSIS_FAILED", "AI trả mã nhu cầu trùng lặp.");
  return a;
}
