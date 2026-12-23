import { createEmptyDraft, advancePhase } from '../draft';
import { invalid, uploadFields } from '../preferences';
import { cost, pick, readSavedPlans, Item } from '../plan';
import { transitionDraft } from '../../state/flowMachine';
import { markerPosition, markerSize } from '../../ui/markerLayout';

const ready = () => ({
  ...createEmptyDraft(),
  imageUri: 'file:///room.jpg',
  consentAccepted: true,
  consentTimestamp: '2026-12-23T01:00:00Z',
  step: 'Ready' as const,
  phase: 'needs' as const,
});

test('default multipart fields match the displayed form', () => {
  expect(uploadFields(ready())).toEqual({
    phase: 'needs',
    context: '{"detectedObjects":[]}',
    budgetVnd: '3000000',
    minItems: '4',
    maxItems: '6',
    style: 'minimalism',
    prompt: '',
    consentAcceptedAt: '2026-12-23T01:00:00Z',
  });
});
test('the API receives Vietnamese labels and no obsolete category or local ID', () => {
  expect(
    uploadFields({
      ...ready(),
      result: { detectedObjects: [{ id: 'o1', label: 'Bàn cạnh giường' }] },
      objectActions: { o1: 'replace' },
    }).replaceItems,
  ).toBe('Bàn cạnh giường');
});
test('invalid drafts cannot silently upload default values', () => {
  for (const changes of [
    { budget: null },
    { budget: 99999 },
    { budget: 1e9 + 1 },
    { minItems: 0 },
    { minItems: 7 },
    { maxItems: 13 },
    { minItems: 1.5 },
    { prompt: 'a'.repeat(501) },
  ]) {
    expect(() => uploadFields({ ...ready(), ...changes })).toThrow();
  }
  expect(invalid({ ...ready(), budget: 1e9, minItems: 1, maxItems: 12 })).toBe(
    '',
  );
  expect(() => uploadFields(createEmptyDraft())).toThrow('CONSENT_REQUIRED');
});
test('replacement count must fit the requested maximum', () => {
  const draft = {
    ...ready(),
    minItems: 1,
    maxItems: 1,
    result: {
      detectedObjects: [
        { id: '1', label: 'Đèn' },
        { id: '2', label: 'Ghế' },
      ],
    },
  };
  expect(
    invalid({ ...draft, objectActions: { '1': 'replace', '2': 'replace' } }),
  ).toBeTruthy();
});
test('a changed photo invalidates previous consent and job identity', () => {
  const start = transitionDraft(ready(), { type: 'START_UPLOAD' }).draft;
  expect(transitionDraft(start, { type: 'START_UPLOAD' }).accepted).toBe(false);
  const failed = transitionDraft(start, { type: 'ANALYSIS_FAILED' }).draft;
  expect(
    transitionDraft(failed, { type: 'START_UPLOAD' }).draft.idempotencyKey,
  ).toBe(start.idempotencyKey);
  const next = transitionDraft(failed, {
    type: 'IMAGE_SET',
    imageUri: 'new',
  }).draft;
  expect(next).toMatchObject({
    consentAccepted: false,
    consentTimestamp: null,
    jobId: null,
    idempotencyKey: null,
  });
});
test('saved entries preserve old choices and reject corrupt storage', () => {
  const value = { id: 'x', date: '2026-01-01', image: 'a', result: {} };
  expect(readSavedPlans(JSON.stringify([value]))[0].choices).toEqual({});
  expect(() => readSavedPlans('[null]')).toThrow();
  expect(() => readSavedPlans('{}')).toThrow();
});
test('cost follows local swaps, removal and reset', () => {
  const item = {
    id: 'a',
    priceVnd: 100,
    alternatives: [{ id: 'b', priceVnd: 250 }],
  } as Item;
  expect(cost([item], { a: 'b' })).toBe(250);
  expect(cost([item], { a: null })).toBe(0);
  expect(pick(item, {})).toBe(item);
});
test('marker targets stay inside the photo and move away from occupied points', () => {
  const first = markerPosition(120, 100, 300, 200, []);
  expect(first).toEqual({ x: 120, y: 100 });
  const second = markerPosition(120, 100, 300, 200, [first]);
  expect(
    Math.hypot(first.x - second.x, first.y - second.y),
  ).toBeGreaterThanOrEqual(markerSize);
  expect(markerPosition(0, 0, 300, 200, [])).toEqual({
    x: markerSize / 2,
    y: markerSize / 2,
  });
});

test('scan submits only consent and phase, not shopping preferences', () => {
  expect(uploadFields({ ...ready(), phase: 'observe', budget: null })).toEqual({
    phase: 'observe', consentAcceptedAt: ready().consentTimestamp,
  });
});

test('review checkpoints clear the previous request key and preserve approved data', () => {
  const scan = { ...ready(), phase: 'observe' as const, jobId: 'old', idempotencyKey: 'old' };
  const observed = { detectedObjects: [{ id: 'o1', label: 'Bàn' }] };
  const review = { ...scan, ...advancePhase(scan, observed) };
  expect(review).toMatchObject({ phase: 'needs', step: 'Ready', jobId: null, idempotencyKey: null, objectActions: { o1: 'keep' } });
  const prepared = { ...observed, design: 'Gỗ', needs: [{ id: 'n1', label: 'Đèn', searchQuery: 'đèn bàn', action: 'add' as const, priority: 'required' as const }] };
  const approved = { ...review, ...advancePhase(review, prepared) };
  expect(approved.phase).toBe('plan');
  expect(JSON.parse(uploadFields(approved).context)).toEqual(prepared);
  expect(approved.objectActions).toEqual({ o1: 'keep' });
});

test('ambiguous object labels must be corrected before confirming needs', () => {
  expect(invalid({ ...ready(), result: { detectedObjects: [
    { id: 'a', label: 'Ghế' }, { id: 'b', label: ' ghế ' },
  ] } })).toBeTruthy();
});
