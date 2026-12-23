import type { RoomDraft, DecorAction } from './draft';

export const defaults = {
  budget: 3_000_000,
  minItems: 4,
  maxItems: 6,
  style: 'minimalism',
};
export const limits = {
  minBudget: 100_000,
  maxBudget: 1_000_000_000,
  items: 12,
  prompt: 500,
};
export const styles = {
  minimalism: 'Tối giản',
  vintage: 'Vintage',
  scandinavian: 'Bắc Âu',
};

export function normalizeStyle(style: string) {
  const id = style?.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(styles, id) ? id : 'auto';
}

export function invalid(d: RoomDraft) {
  const { budget, minItems, maxItems } = d;
  if (
    !budget ||
    !Number.isSafeInteger(budget) ||
    budget < limits.minBudget ||
    budget > limits.maxBudget
  )
    return `Ngân sách từ ${limits.minBudget.toLocaleString('vi-VN')} đến ${limits.maxBudget.toLocaleString('vi-VN')} ₫.`;
  if (
    !minItems ||
    !maxItems ||
    !Number.isInteger(minItems) ||
    !Number.isInteger(maxItems) ||
    minItems < 1 ||
    minItems > maxItems ||
    maxItems > limits.items
  )
    return `Chọn 1–${limits.items} món, số tối thiểu không vượt số tối đa.`;
  if (d.prompt.length > limits.prompt)
    return `Mô tả tối đa ${limits.prompt} ký tự.`;
  const objects = d.result?.detectedObjects ?? [];
  if (objects.some(o => !o.label.trim() || o.label.trim().length > 100))
    return 'Tên đồ vật phải có từ 1 đến 100 ký tự.';
  const labels = objects.map(o => o.label.replace(/,/g, ' ').trim().toLowerCase());
  if (new Set(labels).size !== labels.length)
    return 'Phân biệt đồ vật trùng tên bằng vị trí.';
  const replace = objectLabelsForAction(d, 'replace')
    .split(',')
    .filter(Boolean);
  if (new Set(replace).size > maxItems)
    return 'Số món cần thay vượt số món tối đa.';
  const other = new Set([
    ...objectLabelsForAction(d, 'keep').split(','),
    ...objectLabelsForAction(d, 'remove').split(','),
  ]);
  if (replace.some((label) => other.has(label)))
    return 'Có món vừa cần thay vừa được giữ hoặc bỏ. Hãy kiểm tra lại.';
  return '';
}

export function uploadFields(d: RoomDraft): Record<string, string> {
  if (!d.consentAccepted || !d.consentTimestamp)
    throw new Error('CONSENT_REQUIRED');
  if (d.phase === 'observe')
    return { phase: d.phase, consentAcceptedAt: d.consentTimestamp };
  const issue = invalid(d);
  if (issue) throw new Error(issue);
  const fields: Record<string, string> = {
    phase: d.phase,
    context: JSON.stringify({
      detectedObjects: d.result?.detectedObjects ?? [],
      ...(d.phase === 'plan' ? { design: d.result?.design, needs: d.result?.needs } : {}),
    }),
    consentAcceptedAt: d.consentTimestamp,
    budgetVnd: String(d.budget),
    minItems: String(d.minItems),
    maxItems: String(d.maxItems),
    style: normalizeStyle(d.style),
    prompt: d.prompt,
  };
  for (const [action, key] of [
    ['keep', 'keepItems'],
    ['replace', 'replaceItems'],
    ['remove', 'excludeItems'],
  ] as const) {
    const labels = objectLabelsForAction(d, action);
    if (labels) fields[key] = labels;
  }
  return fields;
}

export function objectLabelsForAction(
  draft: RoomDraft,
  action: DecorAction,
): string {
  return (draft.result?.detectedObjects ?? [])
    .filter((o) => draft.objectActions?.[o.id] === action)
    .map((o) => o.label.replace(/,/g, ' ').trim())
    .filter(Boolean)
    .join(',');
}
