/** Most pages show their readers no date, so each sentence says whose date it speaks of and who could see it. */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateLine } from '../../src/site/major-update.ts';
import type { ChangeEntry } from '../../src/site/record.ts';
import type { StoredChange } from '../../src/store.ts';
import { change, paragraph } from './record.ts';

const [OLD, NEW] = ['2025-02-05T00:00:00Z', '2026-12-09T16:57:00Z'];

function line(documentType: string, dates: Partial<StoredChange>): { text: string; marked: boolean } {
  const entry = { change: { ...change([paragraph('One.')], [paragraph('Two.')]), ...dates }, page: { state: { documentType } } } as ChangeEntry;
  const { markup } = dateLine(entry);
  return { text: markup.replace(/<[^>]+>/g, ''), marked: markup.includes('unmoved') };
}

const still = { publicDateMoved: 'no', publicDateBefore: OLD, publicDateAfter: OLD } as const;
const moved = { publicDateMoved: 'yes', publicDateBefore: OLD, publicDateAfter: NEW } as const;

const cases: [documentType: string, dates: Partial<StoredChange>, text: string, marked: boolean][] = [
  ['guide', still, 'In GOV.UK’s data, the last major update was still 5 February 2025. The page shows no date.', false],
  ['guide', moved, 'GOV.UK recorded a major update on 9 December 2026 (the one before: 5 February 2025). The page shows no date.', false],
  ['detailed_guide', still, 'The date shown on the page stayed at 5 February 2025.', true],
  ['detailed_guide', moved, 'The date shown on the page went from 5 February 2025 to 9 December 2026.', false],
  ['manual_section', still, 'In GOV.UK’s data, the last major update was still 5 February 2025. The page shows another date, which this record does not hold.', false],
  ['guide', { publicDateMoved: 'unknown', publicDateBefore: null, publicDateAfter: null }, 'GOV.UK’s data hold no date to compare.', false],
];
for (const [documentType, dates, text, marked] of cases) {
  test(`on a ${documentType} whose date ${dates.publicDateMoved === 'yes' ? 'moved' : dates.publicDateMoved === 'no' ? 'stood still' : 'is not known'}, the line says so${marked ? ' with the mark' : ''}`, () => {
    assert.deepEqual(line(documentType, dates), { text, marked });
  });
}

test('an event of the whole page has no line about dates', () => {
  assert.equal(line('guide', { ...still, kind: 'withdrawn' }).text, '');
});
