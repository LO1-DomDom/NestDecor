export type Offer = {
  id: string;
  needId: string;
  category: string;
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
export type Result = {
  roomSummary?: string;
  detectedObjects?: { category: string; label: string; id: string }[];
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
export const labels: Record<string, string> = {
  desk: 'Bàn làm việc',
  bed: 'Giường',
  wardrobe: 'Tủ quần áo',
  mattress: 'Nệm',
  lamp: 'Đèn',
  chair: 'Ghế',
  rug: 'Thảm',
  shelf: 'Kệ',
  plant: 'Cây xanh',
  curtain: 'Rèm',
  art: 'Tranh',
  storage: 'Hộp đựng',
  cushion: 'Gối',
  table: 'Bàn',
  mirror: 'Gương',
  clock: 'Đồng hồ',
};

export type AnalysisProgress = {
  phase: 'planning' | 'searching' | 'comparing' | 'placing';
  groups: string[];
  round?: number;
  category?: string;
  attempt?: number;
  finished?: number;
  searches?: number;
  candidates?: number;
  budgetVnd: number;
  remainingVnd: number;
  skipped: string[];
  chosen: Pick<Offer, 'id' | 'category' | 'title' | 'priceVnd' | 'imageUrl'>[];
};
