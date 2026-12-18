/**
 * What became of GOV.UK's date of the last major update.
 *
 * GOV.UK's editors record each edit as major or minor, and only a major one
 * sets a new date. Most kinds of page do not show that date, so each sentence
 * says what stands in GOV.UK's data and what a reader could see.
 */

import { dateShown } from '../document-types.ts';
import { day, longDate } from './dates.ts';
import { html, nothing } from './html.ts';
import type { Html } from './html.ts';
import type { Link } from './layout.ts';
import type { ChangeEntry, PageEntry } from './record.ts';

const UNSEEN = { 'not-shown': 'The page shows no date.', 'another-date': 'The page shows another date, which this record does not hold.' } as const;

export const shownOn = ({ page, to }: ChangeEntry): ReturnType<typeof dateShown> => dateShown(to?.version.documentType ?? page.state.documentType);

function dateSentence(entry: ChangeEntry): string {
  const { publicDateMoved: moved, publicDateBefore: before, publicDateAfter: after } = entry.change;
  const shown = shownOn(entry);
  if (moved === 'unknown' || !after) return 'GOV.UK’s data hold no date to compare.';
  const stayed = before !== null && day(before) === day(after);
  const own = moved === 'yes' && before === after ? ' The page’s own list of changes has a new entry.' : '';
  if (shown === 'shown') {
    if (stayed) return `The date shown on the page stayed at ${longDate(after)}.${own}`;
    return before ? `The date shown on the page went from ${longDate(before)} to ${longDate(after)}.` : `The date shown on the page is now ${longDate(after)}.`;
  }
  if (moved === 'no' || own) return `In GOV.UK’s data, the last major update was still ${longDate(after)}.${own} ${UNSEEN[shown]}`;
  const earlier = before && !stayed ? ` (the one before: ${longDate(before)})` : '';
  return `GOV.UK recorded ${stayed ? 'another' : 'a'} major update on ${longDate(after)}${earlier}. ${UNSEEN[shown]}`;
}

/** The mark stands only where readers saw a date and it did not move with the words. */
export function dateLine(entry: ChangeEntry): Html {
  if (entry.change.kind !== 'wording') return nothing;
  const isMarked = shownOn(entry) === 'shown' && entry.change.publicDateMoved === 'no';
  return html`<p class="standing-date${isMarked ? ' unmoved' : ''}">${dateSentence(entry)}</p>`;
}

/** Stands once above a ledger, so that no entry has to repeat it. */
export const dateExplanation = (to: Link): Html =>
  html`GOV.UK’s editors record each edit as major or minor. Only a major one sets a new date, and most of these pages do not show that date to readers. <a href="${to('methods/#last-major-update')}">What the dates mean</a>.`;

/** The date now, for the head of a page and for tables. */
export function majorUpdateNow({ state }: PageEntry): Html {
  if (!state.publicUpdatedAt) return html`None given`;
  const shown = dateShown(state.documentType);
  return html`${longDate(state.publicUpdatedAt)}${shown === 'shown' ? nothing : html` <span class="quiet-note">(${shown === 'not-shown' ? 'not shown on the page' : 'the page shows another date'})</span>`}`;
}
