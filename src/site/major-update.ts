/**
 * What GOV.UK's data said of a change: its date of the last major update and
 * the notes of its change history.
 *
 * GOV.UK's editors record each edit as major or minor. Most kinds of page do
 * not show the date, and on guides it does not always move when a note is
 * added, so an unmoved date does not show that an edit was published as
 * minor. Each sentence therefore says what stands in GOV.UK's data and what a
 * reader could see, and leaves the kind of edit open.
 */

import { dateShown } from '../document-types.ts';
import { clock, day, longDate } from './dates.ts';
import { html, nothing } from './html.ts';
import type { Html } from './html.ts';
import type { Link } from './layout.ts';
import type { ChangeEntry, NoteOnRecord, PageEntry } from './record.ts';

const UNSEEN = { 'not-shown': 'The page shows no date.', 'another-date': 'The page shows another date, which this record does not hold.' } as const;

export const shownOn = ({ page, to }: ChangeEntry): ReturnType<typeof dateShown> => dateShown(to?.version.documentType ?? page.state.documentType);

/** Whether GOV.UK's date or its change history moved between the two readings, as far as the record can tell. */
export const isNoted = ({ change, notes }: ChangeEntry): boolean => change.publicDateMoved === 'yes' || notes.length > 0;

function dateSentence(entry: ChangeEntry): string {
  const { publicDateMoved: moved, publicDateBefore: before, publicDateAfter: after } = entry.change;
  const shown = shownOn(entry);
  if (moved === 'unknown' || !after) return 'GOV.UK’s data hold no date to compare.';
  // The history moved, yet the record holds no note dated between the readings: GOV.UK may have reworded one.
  const history = moved === 'yes' && before === after && entry.notes.length === 0 ? ' The newest note of GOV.UK’s change history for the page changed.' : '';
  if (shown === 'shown') {
    if (before !== null && day(before) === day(after)) return `The date shown on the page stayed at ${longDate(after)}.${history}`;
    return before ? `The date shown on the page went from ${longDate(before)} to ${longDate(after)}.` : `The date shown on the page is now ${longDate(after)}.`;
  }
  const unseen = UNSEEN[shown];
  if (before === after) return `In GOV.UK’s data, the date of the last major update was ${longDate(after)} before and after.${history} ${unseen}`;
  if (before === null) return `In GOV.UK’s data, the date of the last major update became ${longDate(after)}. ${unseen}`;
  if (day(before) === day(after)) return `In GOV.UK’s data, the last major update moved from ${clock(before)} to ${clock(after)} on ${longDate(after)}. ${unseen}`;
  return `In GOV.UK’s data, the date of the last major update went from ${longDate(before)} to ${longDate(after)}. ${unseen}`;
}

/** One note of GOV.UK's change history, quoted as GOV.UK wrote it. */
function noteLine({ date, note, goneBy }: NoteOnRecord): Html {
  const gone = goneBy ? `, which the change history no longer held on ${longDate(goneBy)}` : '';
  if (note === '') return html`<p class="standing-date govuk-note">GOV.UK’s change history has an entry of ${longDate(date)} without words${gone}.</p>`;
  return html`<p class="standing-date govuk-note">GOV.UK’s note of ${longDate(date)}${gone}: <q>${note}</q></p>`;
}

/**
 * The date line of a change, and the notes dated between its two readings. The
 * mark stands only where readers saw a date, it did not move with the words,
 * and the record holds no note from between the readings.
 */
export function dateLine(entry: ChangeEntry): Html {
  if (entry.change.kind !== 'wording') return nothing;
  const isMarked = shownOn(entry) === 'shown' && entry.change.publicDateMoved === 'no' && entry.notes.length === 0;
  return html`<p class="standing-date${isMarked ? ' unmoved' : ''}">${dateSentence(entry)}</p>${entry.notes.map((note) => html`\n${noteLine(note)}`)}`;
}

/** Stands once above a ledger, so that no entry has to repeat it. */
export const dateExplanation = (to: Link): Html =>
  html`GOV.UK’s editors record each edit as major or minor, and a major one can carry a note. Most of these pages do not show GOV.UK’s date of the last major update, and on guides that date does not always move when a note is added. <a href="${to('methods/#last-major-update')}">What the dates and notes mean</a>.`;

/** The date now, for the head of a page and for tables. */
export function majorUpdateNow({ state }: PageEntry): Html {
  if (!state.publicUpdatedAt) return html`None given`;
  const shown = dateShown(state.documentType);
  return html`${longDate(state.publicUpdatedAt)}${shown === 'shown' ? nothing : html` <span class="quiet-note">(${shown === 'not-shown' ? 'not shown on the page' : 'the page shows another date'})</span>`}`;
}

/** The newest note of the change history, for the head of a page where it is younger than the date beside it. */
export function newestNote({ state }: PageEntry): Html {
  const latest = state.latestChangeNote;
  if (!latest || (state.publicUpdatedAt !== null && latest.date <= state.publicUpdatedAt)) return nothing;
  return html`<div class="wide"><dt>Newest note, in GOV.UK’s data</dt><dd>${longDate(latest.date)}${latest.note ? html`: <q>${latest.note}</q>` : nothing}</dd></div>\n`;
}
