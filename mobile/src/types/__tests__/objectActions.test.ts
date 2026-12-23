import { createEmptyDraft, objectLabelsForAction } from '../draft';

test('different objects of the same kind get independent choices', () => {
  const draft = {
    ...createEmptyDraft(),
    result: {
      detectedObjects: [
        { id: 'o1', label: 'Ghế cạnh bàn' },
        { id: 'o2', label: 'Ghế cạnh cửa sổ' },
      ],
    },
    objectActions: { o1: 'keep' as const, o2: 'replace' as const },
  };
  expect(objectLabelsForAction(draft, 'keep')).toBe('Ghế cạnh bàn');
  expect(objectLabelsForAction(draft, 'replace')).toBe('Ghế cạnh cửa sổ');
  expect(objectLabelsForAction(draft, 'remove')).toBe('');
});
