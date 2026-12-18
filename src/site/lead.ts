/** The leading passages of a change, as the ledgers and feeds quote them: the words themselves, with their edits marked. */

import type { BlockChange, WordDiff } from '../types.ts';
import { condense } from './excerpt.ts';
import { html, join, nothing } from './html.ts';
import type { Html } from './html.ts';
import { CELL, headerFor, isRow, movedNote, piece, rowCells } from './passage.ts';
import type { ChangeEntry } from './record.ts';
import { eventLine } from './summary.ts';
import type { Account, Lead } from './summary.ts';
import { count, countInWords, list, quote, shorten } from './words.ts';

const LONGEST_INTRODUCTION = 120;

const isEdit = ({ op, text }: WordDiff): boolean => op !== 'same' && text.trim() !== '';

/** 'Standard rate. Weekly rate: £73.90 £76.70'. Cells that stayed the same are left out. */
function row(change: BlockChange, entry: ChangeEntry): Html {
  const cells = rowCells(change);
  const plain = html`${condense(change.diff.map(({ op, text }) => ({ op, text: text.replaceAll(CELL, ', ') }))).map(piece)}`;
  if (change.op !== 'changed' || !cells) return plain;
  const [name, ...rest] = cells;
  const header = headerFor(wholeRow(change, entry) ?? change, entry);
  const edited = rest.flatMap((cell, index) => (cell.some(isEdit) ? [html`${header?.[index + 1] ? html`<span class="intro">${header[index + 1]}:</span> ` : nothing}${condense(cell).map(piece)}`] : []));
  if (edited.length === 0) return plain;
  return name!.every(({ text }) => text.trim() === '') ? join(edited, ', ') : html`${name!.map(piece)}: ${join(edited, ', ')}`;
}

/** The passage of the change from which a quoted row was taken. */
const wholeRow = ({ after, before }: BlockChange, { change }: ChangeEntry): BlockChange | undefined =>
  change.blocks.find((block) => (after ? block.after?.text === after.text : block.before?.text === before!.text));

function words(change: BlockChange, entry: ChangeEntry): Html {
  if (!change.diff.some(isEdit) && change.op === 'changed') {
    const link = change.after?.links?.find(({ href }) => !change.before?.links?.some((other) => other.href === href)) ?? change.after?.links?.[0];
    return html`The link on ${quote(shorten(link?.text ?? change.after!.text, 90))} leads to another address.`;
  }
  if (isRow(change)) return row(change, entry);
  const introduction = (change.after ?? change.before)!.kind === 'list-item' && change.lead && change.op !== 'moved' ? html`<span class="intro">${shorten(change.lead, LONGEST_INTRODUCTION)}</span> ` : nothing;
  return html`${introduction}${condense(change.diff).map(piece)}`;
}

/** What a reader must know so as not to take the quotation for more than it is. */
function notes({ change, times, elsewhere, stillGiven }: Lead): string[] {
  const where = change.op === 'added' ? 'stood elsewhere on the page before' : 'still stand elsewhere on the page';
  return [
    movedNote(change),
    elsewhere === 'same' ? `The same words ${where}.` : elsewhere === 'alike' ? `Much the same words ${where}.` : '',
    stillGiven.length > 0 ? `${list(stillGiven.map((text) => `‘${text}’`))} still ${stillGiven.length === 1 ? 'stands' : 'stand'} elsewhere on the page.` : '',
    times > 1 ? `The same edit was made in ${countInWords(times - 1, isRow(change) ? 'other row' : 'other passage')}.` : '',
  ].filter((note) => note !== '');
}

/** The heading over a passage, marked itself where it came or went with the passage. */
function place({ under, section }: Lead): Html {
  if (!under) return nothing;
  const text = shorten(under, 110);
  return html`<p class="place">${section ? piece({ op: section, text }, 0, []) : text}</p>`;
}

export function renderLeads(entry: ChangeEntry, { leads, others }: Account = entry.account, link?: string): Html {
  if (entry.change.kind !== 'wording') return html`<p class="event">${eventLine(entry.change)}</p>`;
  const rest = others > 0 ? (leads.length > 0 ? `and ${count(others, 'other passage')}` : `${count(others, 'passage')} changed`) : '';
  return html`<ul class="leads">
${leads.map((lead, index) => {
    const previous = leads[index - 1];
    const own = notes(lead);
    return html`<li>${previous && previous.under === lead.under && previous.section === lead.section ? nothing : place(lead)}<p class="said">${words(lead.change, entry)}</p>${own.length > 0 ? html`<p class="aside">${own.join(' ')}</p>` : nothing}</li>\n`;
  })}</ul>
${rest ? html`<p class="others">${link ? html`<a href="${link}">${rest}</a>` : rest}</p>` : nothing}`;
}
