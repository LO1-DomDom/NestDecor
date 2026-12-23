export type Offer = {
  id: string;
  needId: string;
  needLabel?: string;
  title: string;
  priceVnd: number;
  imageUrl?: string;
  productUrl: string;
  source: string;
  fit?: string;
};
export type Item = Offer & {
  alternatives?: Offer[];
  placement: {
    status: string;
    anchorX: number | null;
    anchorY: number | null;
    placementHint: string;
    reason: string;
  };
};
export type Need = {
  id: string;
  label: string;
  searchQuery: string;
  priority: 'required' | 'optional';
  action: 'add' | 'replace';
};
export type Result = {
  design?: string;
  needs?: Need[];
  detectedObjects?: { label: string; id: string }[];
  plan?: {
    items: Item[];
    summary: string;
    budgetVnd: number;
    warnings?: string[];
  };
};
export type Choice = Record<string, string | null>;
export type Saved = {
  id: string;
  date: string;
  image: string;
  ratio: number;
  result: Result;
  choices: Choice;
};
export const money = (v: number) => v.toLocaleString('vi-VN') + ' ₫';
export const options = (item: Item): Offer[] => [
  item,
  ...(item.alternatives ?? []),
];
export function pick(item: Item, choices: Choice) {
  const id = choices[item.id];
  return id === null ? null : (options(item).find((o) => o.id === id) ?? item);
}
export function cost(items: Item[], choices: Choice) {
  return items.reduce((sum, i) => sum + (pick(i, choices)?.priceVnd ?? 0), 0);
}
// Old saved plans without a need label still display their product title.
export const offerLabel = (offer: Offer) => offer.needLabel || offer.title;

export type AnalysisProgress = {
  phase: 'planning' | 'searching' | 'comparing' | 'placing';
  needs: { id: string; label: string }[];
  round?: number;
  needId?: string;
  label?: string;
  attempt?: number;
  finished?: number;
  searches?: number;
  candidates?: number;
  budgetVnd: number;
  remainingVnd: number;
  skipped: string[];
  chosen: Pick<Offer, 'id' | 'needId' | 'title' | 'priceVnd' | 'imageUrl'>[];
};

export function readSavedPlans(json: string): Saved[] {
  const entries = JSON.parse(json);
  if (!Array.isArray(entries)) throw new Error('INVALID_SAVED_PLANS');
  return entries.map((entry) => {
    const plan = entry?.result?.plan;
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      typeof entry.image !== 'string' ||
      !entry.result ||
      (plan &&
        (!Array.isArray(plan.items) ||
          !Number.isFinite(plan.budgetVnd) ||
          plan.items.some(
            (item: Item) =>
              !item?.id ||
              !Number.isFinite(item.priceVnd) ||
              !item.placement ||
              (item.alternatives != null && !Array.isArray(item.alternatives)),
          )))
    ) {
      throw new Error('INVALID_SAVED_PLANS');
    }
    return {
      ...entry,
      choices: entry.choices ?? {},
      ratio: entry.ratio > 0 ? entry.ratio : 1.5,
    };
  });
}
