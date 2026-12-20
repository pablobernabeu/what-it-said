/**
 * Most pages show their readers no date, and on guides GOV.UK's date does not
 * always move when a note is added. Each sentence therefore says whose date it
 * speaks of and who could see it, quotes the notes dated between the readings,
 * and never says that an edit was published as minor.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateLine, isNoted, newestNote } from '../../src/site/major-update.ts';
import type { ChangeEntry, NoteOnRecord, PageEntry } from '../../src/site/record.ts';
import type { PageState, StoredChange } from '../../src/store.ts';
import { change, paragraph } from './record.ts';

const [OLD, NEW] = ['2025-02-05T00:00:00Z', '2026-12-09T16:57:00Z'];
const NOTE: NoteOnRecord = { date: '2026-12-09T16:57:00Z', note: 'Rates for 2027 added.' };

function entryOf(documentType: string, dates: Partial<StoredChange>, notes: NoteOnRecord[] = []): ChangeEntry {
  return { change: { ...change([paragraph('One.')], [paragraph('Two.')]), ...dates }, page: { state: { documentType } }, notes } as ChangeEntry;
}

/** The text of each paragraph of the line, and whether the mark stands. */
function line(documentType: string, dates: Partial<StoredChange>, notes: NoteOnRecord[] = []): { text: string[]; marked: boolean } {
  const { markup } = dateLine(entryOf(documentType, dates, notes));
  const text = [...markup.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(([, inner]) => inner!.replace(/<[^>]+>/g, ''));
  return { text, marked: markup.includes('unmoved') };
}

const still = { publicDateMoved: 'no', publicDateBefore: OLD, publicDateAfter: OLD } as const;
const moved = { publicDateMoved: 'yes', publicDateBefore: OLD, publicDateAfter: NEW } as const;
/** The newest note of the history moved, and the date did not. */
const historyOnly = { publicDateMoved: 'yes', publicDateBefore: OLD, publicDateAfter: OLD } as const;

const cases: [name: string, documentType: string, dates: Partial<StoredChange>, notes: NoteOnRecord[], text: string[], marked: boolean][] = [
  ['a guide whose date stood still', 'guide', still, [], ['In GOV.UK’s data, the date of the last major update was 5 February 2025 before and after. The page shows no date.'], false],
  ['a guide whose date moved', 'guide', moved, [], ['In GOV.UK’s data, the date of the last major update went from 5 February 2025 to 9 December 2026. The page shows no date.'], false],
  ['a guide whose date moved within a day', 'guide', { ...moved, publicDateBefore: '2026-12-09T09:00:00Z' }, [], ['In GOV.UK’s data, the last major update moved from 09:00 to 16:57 on 9 December 2026. The page shows no date.'], false],
  ['a guide that had no date before', 'guide', { ...moved, publicDateBefore: null }, [], ['In GOV.UK’s data, the date of the last major update became 9 December 2026. The page shows no date.'], false],
  ['a detailed_guide whose date stood still', 'detailed_guide', still, [], ['The date shown on the page stayed at 5 February 2025.'], true],
  ['a detailed_guide whose date moved', 'detailed_guide', moved, [], ['The date shown on the page went from 5 February 2025 to 9 December 2026.'], false],
  ['a manual_section whose date stood still', 'manual_section', still, [], ['In GOV.UK’s data, the date of the last major update was 5 February 2025 before and after. The page shows another date, which this record does not hold.'], false],
  ['a guide whose date is not known', 'guide', { publicDateMoved: 'unknown', publicDateBefore: null, publicDateAfter: null }, [], ['GOV.UK’s data hold no date to compare.'], false],
  // As on the basic State Pension: a note on the new rate, beside a date that had not moved for years.
  ['a guide whose date stood still beside a note', 'guide', still, [NOTE], [
    'In GOV.UK’s data, the date of the last major update was 5 February 2025 before and after. The page shows no date.',
    'GOV.UK’s note of 9 December 2026: Rates for 2027 added.',
  ], false],
  ['a detailed_guide whose date stood still beside a note', 'detailed_guide', still, [NOTE], ['The date shown on the page stayed at 5 February 2025.', 'GOV.UK’s note of 9 December 2026: Rates for 2027 added.'], false],
  ['a guide whose history moved without a note dated between the readings', 'guide', historyOnly, [], [
    'In GOV.UK’s data, the date of the last major update was 5 February 2025 before and after. The newest note of GOV.UK’s change history for the page changed. The page shows no date.',
  ], false],
  ['a detailed_guide whose history moved without a note dated between the readings', 'detailed_guide', historyOnly, [], [
    'The date shown on the page stayed at 5 February 2025. The newest note of GOV.UK’s change history for the page changed.',
  ], false],
  ['a guide with a note that GOV.UK later removed', 'guide', still, [{ ...NOTE, goneBy: '2027-01-04T05:30:00Z' }], [
    'In GOV.UK’s data, the date of the last major update was 5 February 2025 before and after. The page shows no date.',
    'GOV.UK’s note of 9 December 2026, which the change history no longer held on 4 January 2027: Rates for 2027 added.',
  ], false],
  ['a guide with an entry without words', 'guide', moved, [{ ...NOTE, note: '' }], [
    'In GOV.UK’s data, the date of the last major update went from 5 February 2025 to 9 December 2026. The page shows no date.',
    'GOV.UK’s change history has an entry of 9 December 2026 without words.',
  ], false],
];

for (const [name, documentType, dates, notes, text, marked] of cases) {
  test(`on ${name}, the line says what GOV.UK’s data show${marked ? ', with the mark' : ''}`, () => {
    assert.deepEqual(line(documentType, dates, notes), { text, marked });
  });
}

test('no line says or implies that an edit was published as minor', () => {
  for (const [name, documentType, dates, notes] of cases) {
    for (const text of line(documentType, dates, notes).text) assert.doesNotMatch(text, /\bminor\b|\bstill\b|did not record|not recorded/i, name);
  }
});

test('a note is quoted as GOV.UK wrote it, and its words are escaped', () => {
  const { markup } = dateLine(entryOf('guide', still, [{ date: NOTE.date, note: 'Fees <£10> & “more”' }]));
  assert.match(markup, /<p class="standing-date govuk-note">GOV\.UK’s note of 9 December 2026: <q>Fees &lt;£10&gt; &amp; “more”<\/q><\/p>/);
});

test('a change counts as noted when the date or the history moved, or a note is dated between its readings', () => {
  assert.equal(isNoted(entryOf('guide', still)), false);
  assert.equal(isNoted(entryOf('guide', moved)), true);
  assert.equal(isNoted(entryOf('guide', historyOnly)), true);
  assert.equal(isNoted(entryOf('guide', still, [NOTE])), true);
});

test('an event of the whole page has no line about dates', () => {
  assert.deepEqual(line('guide', { ...still, kind: 'withdrawn' }, [NOTE]).text, []);
});

test('the head of a page names the newest note only where it is younger than the date', () => {
  const head = (state: Partial<PageState>): string =>
    newestNote({ state: { publicUpdatedAt: OLD, latestChangeNote: null, ...state } } as PageEntry).markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  // 23:01 UTC on 5 April is past midnight in London, where GOV.UK dates its pages.
  assert.equal(head({ latestChangeNote: { date: '2026-04-05T23:01:01Z', note: 'The full basic State Pension rate has changed.' } }), 'Newest note, in GOV.UK’s data 6 April 2026: The full basic State Pension rate has changed.');
  assert.equal(head({ latestChangeNote: { date: '2022-09-07T10:39:30Z', note: 'New chapter.' } }), '');
  assert.equal(head({ latestChangeNote: { date: OLD, note: 'The same update.' } }), '');
  assert.equal(head({}), '');
});
