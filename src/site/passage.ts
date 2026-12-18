/**
 * The earlier and the later wording of one passage in a single text: removed
 * words struck through, added words underlined.
 *
 * Screen readers mostly ignore both marks, so hidden words say where an edit
 * begins and ends. They also survive when somebody copies the passage into an
 * email, where the marks are lost.
 */

import type { BlockChange, TextBlock, WordDiff } from '../types.ts';
import type { VersionEntry } from './record.ts';
import { html, nothing } from './html.ts';
import type { Html } from './html.ts';
import { countInWords, quote, shorten } from './words.ts';

const hidden = (text: string): Html => html`<span class="hidden">${text}</span>`;

const removed = (text: string): Html => html`${hidden('[removed: ')}<del>${text}</del>${hidden(']')}`;
const added = (text: string): Html => html`${hidden('[added: ')}<ins>${text}</ins>${hidden(']')}`;

/** Space around an edit stays outside the mark, where a line through it would look like a dash. */
export function piece({ op, text }: WordDiff, index: number, all: WordDiff[]): Html {
  if (op === 'same') return html`${text}`;
  const [, before, words, after] = /^(\s*)(.*?)(\s*)$/su.exec(text)!;
  if (words === '') return html`${text}`;
  const mark = op === 'removed' ? removed(words!) : added(words!);
  // A removal with its replacement behind it needs a gap between the two.
  const next = all[index + 1];
  const gap = op === 'removed' && next?.op === 'added' && after === '' && !/^\s/.test(next.text) ? ' ' : after;
  return html`${before}${mark}${gap}`;
}

export const CELL = ' | ';

/** The pieces of a table row cell by cell, or nothing when the edit touched the cells themselves. */
function cellsOf(diff: WordDiff[]): WordDiff[][] | undefined {
  const cells: WordDiff[][] = [[]];
  for (const { op, text } of diff) {
    const parts = text.split('|');
    if (parts.length > 1 && op !== 'same') return undefined;
    parts.forEach((part, index) => {
      if (index > 0) cells.push([]);
      cells.at(-1)!.push({ op, text: part });
    });
  }
  return cells.map((cell) => {
    const texts = cell.map(({ text }) => text);
    const filled = cell.map((part, index) => ({
      ...part,
      text: index === 0 ? texts[index]!.trimStart() : index === cell.length - 1 ? texts[index]!.trimEnd() : texts[index]!,
    }));
    return filled.filter(({ text }) => text !== '');
  });
}

/** The first row of the table in which a row stands. */
function headerOf(row: TextBlock, blocks: TextBlock[]): string[] | undefined {
  const width = row.text.split(CELL).length;
  let at = blocks.findIndex((block) => block.kind === 'table-row' && block.text === row.text);
  if (at < 0) return undefined;
  while (blocks[at - 1]?.kind === 'table-row' && blocks[at - 1]!.text.split(CELL).length === width) at--;
  const header = blocks[at]!;
  return header.text === row.text ? undefined : header.text.split(CELL);
}

export interface Versions {
  from?: VersionEntry | undefined;
  to?: VersionEntry | undefined;
}

export const isRow = (change: BlockChange): boolean => (change.after ?? change.before)!.kind === 'table-row';

/**
 * Where a passage went that stands in another place now. The place is the
 * sentence that introduces it, where that is what differs, and else the heading
 * above it. The record gives the old headings of every passage that moved, and
 * the present ones where they stayed the same.
 */
export function movedNote({ op, context, contextBefore = context, lead, leadBefore, along = 0 }: BlockChange): string {
  if (op !== 'moved') return '';
  const quote = (text: string): string => `‘${shorten(text.replace(/[:.]$/, ''), 90)}’`;
  const company = along > 0 ? `, together with ${countInWords(along, 'passage')} below it` : '';
  const heading = (headings: string[]): string => headings.at(-1) ?? 'the top of the page';
  const [from, until] = leadBefore !== lead ? [leadBefore ?? heading(contextBefore), lead ?? heading(context)] : [heading(contextBefore), heading(context)];
  return from === until ? `Moved to another place under ${quote(until)}${company}.` : `Moved from ${quote(from)} to ${quote(until)}${company}.`;
}

/** Items that were added or removed together, with the same labels, read best as the list they were. */
function sameList(a: BlockChange, b: BlockChange): boolean {
  const item = (change: BlockChange): boolean => (change.after ?? change.before)!.kind === 'list-item';
  return item(a) && item(b) && a.op === b.op && a.op !== 'changed' && a.labels.join() === b.labels.join() && a.elsewhere === b.elsewhere && a.context.join('\n') === b.context.join('\n') && a.lead === b.lead && movedNote(a) === movedNote(b);
}

export const headerFor = (change: BlockChange, { from, to }: Versions): string[] | undefined =>
  headerOf((change.after ?? change.before)!, (change.after ? to : from)?.version.blocks ?? []);

/** The text of a heading row that came or went together with the row below it. */
const ownHeader = (a: BlockChange, b: BlockChange): string | undefined => (a.op === b.op && a.op !== 'changed' ? (a.after ?? a.before)!.text : undefined);

/** Whether two neighbouring passages can be shown as one piece. Rows of one table then share its heading row. */
export function belongTogether(a: BlockChange, b: BlockChange, versions: Versions): boolean {
  if (!isRow(a) || !isRow(b)) return sameList(a, b);
  const [first, second] = [headerFor(a, versions), headerFor(b, versions)];
  return second !== undefined && second.join(CELL) === (first?.join(CELL) ?? ownHeader(a, b));
}

/** The cells of a row, each with its own edits. */
export function rowCells(change: BlockChange): WordDiff[][] | undefined {
  const { op } = change;
  if (op === 'changed' || op === 'moved') return cellsOf(change.diff);
  return (change.after ?? change.before)!.text.split('|').map((text): WordDiff[] => [{ op, text: text.trim() }]);
}

function table(rows: BlockChange[], versions: Versions): Html {
  const header = headerFor(rows.at(-1)!, versions);
  const [first, ...rest] = rows;
  // A new table has its heading row among the new rows.
  const isNew = rest.length > 0 && header !== undefined && headerFor(first!, versions) === undefined;
  return isNew ? tableOf(rest, rowCells(first!)!) : tableOf(rows, header?.map((text): WordDiff[] => [{ op: 'same', text }]));
}

function tableOf(rows: BlockChange[], header: WordDiff[][] | undefined): Html {
  const cells = rows.map(rowCells);
  const width = cells[0]?.length;
  if (!cells.every((row) => row !== undefined && row.length === width)) return html`${rows.map((row) => html`<p>${row.diff.map(piece)}</p>`)}`;
  return html`<div class="scroll"><table>
${header && header.length === width ? html`<thead><tr>${header.map((cell) => (cell.every(({ text }) => text === '') ? html`<td></td>` : html`<th scope="col">${cell.map(piece)}</th>`))}</tr></thead>\n` : nothing}<tbody>
${cells.map((row) => html`<tr>${row!.map((cell, index) => (index === 0 ? html`<th scope="row">${cell.map(piece)}</th>` : html`<td>${cell.map(piece)}</td>`))}</tr>\n`)}</tbody>
</table></div>`;
}

const bareAddress = (href: string): string => href.replace(/^https?:\/\/(?:www\.)?/, '');

/** Links whose address changed, when nothing in the visible words tells of it. */
function linkNotes(change: BlockChange): Html {
  if (change.op === 'added' || change.op === 'removed') return nothing;
  const before = change.before?.links ?? [];
  const after = change.after?.links ?? [];
  const gone = before.filter((link) => !after.some((other) => other.href === link.href));
  const come = after.filter((link) => !before.some((other) => other.href === link.href));
  if (gone.length + come.length === 0) return nothing;
  const note = (verb: string, links: typeof gone, mark: (text: string) => Html): Html[] =>
    links.map((link) => html`<li>The link on ${quote(link.text)} ${verb} ${mark(link.href.startsWith('/') ? `gov.uk${link.href}` : bareAddress(link.href))}</li>`);
  return html`<ul class="links">${note('led to', gone, removed)}${note(gone.length > 0 ? 'now leads to' : 'is new and leads to', come, added)}</ul>`;
}

const ELSEWHERE = { added: 'stood elsewhere on the page before', removed: 'still stand elsewhere on the page' } as const;

/** Says of words that came or went whether the page had them, or has them, in another place. */
const elsewhereNote = (op: BlockChange['op']): string => (op === 'added' || op === 'removed' ? `The same words ${ELSEWHERE[op]}.` : '');

/** One changed passage, or several that belong together. */
export function renderPassage(changes: BlockChange[], versions: Versions = {}): Html {
  const first = changes[0]!;
  const body = isRow(first) ? table(changes, versions) : changes.map((change) => html`<p class="${(change.after ?? change.before)!.kind}">${change.diff.map(piece)}</p>\n`);
  const note = movedNote(first) || (first.elsewhere ? elsewhereNote(first.op) : '');
  return html`${body}${changes.map(linkNotes)}${note ? html`<p class="aside">${note}</p>` : nothing}`;
}
