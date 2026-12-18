/**
 * What a change comes to, in the words that changed. The site quotes the
 * sentences with the most at stake and counts the rest. It says nothing about
 * them in words of its own, which could be untrue.
 */

import type { StoredChange } from '../store.ts';
import type { BlockChange, TextBlock, WordDiff } from '../types.ts';
import { similarity } from '../words.ts';
import { changedSentences, condense, sideOf } from './excerpt.ts';
import { isMinor, PageText, rank } from './rank.ts';
import type { Elsewhere } from './rank.ts';
import { count, shorten } from './words.ts';

/** One changed sentence, list item or table row that stands for the change. */
export interface Lead {
  change: BlockChange;
  /** The nearest heading above it, and whether the heading came or went with it. */
  under: string | undefined;
  section: 'added' | 'removed' | undefined;
  /** Passages in which the same words gave way to the same words. */
  times: number;
  elsewhere: Elsewhere;
  stillGiven: string[];
}

export interface Account {
  leads: Lead[];
  /** Changed passages that the leads do not show. */
  others: number;
}

interface Texts {
  from?: TextBlock[] | undefined;
  to?: TextBlock[] | undefined;
}

const MOST_LEADS = 3;

/**
 * A passage that only moved is shown once on its page and kept out of the
 * account, unless its new heading or lead-in gives it a label of more than a
 * minor edit: another negation, word of duty or condition.
 */
export const isCounted = (block: BlockChange): boolean => block.op !== 'moved' || !isMinor(block);

const isRow = (change: BlockChange): boolean => (change.after ?? change.before)!.kind === 'table-row';

/** The same edit has the same key wherever it was made. */
function editKey({ op, diff }: BlockChange): string {
  const edits = diff.filter((piece) => piece.op !== 'same').map((piece) => `${piece.op} ${piece.text.trim()}`);
  return op === 'changed' ? [...new Set(edits)].join('\n') : `${op} ${diff.map(({ text }) => text).join('')}`;
}

/** Two new sentences that say nearly the same, such as one for applicants and one for their partners. */
const repeats = (a: BlockChange, b: BlockChange): boolean => {
  if (a.op !== b.op || a.op === 'changed' || a.op === 'moved' || isRow(a)) return false;
  const text = (change: BlockChange): string => (change.after ?? change.before)!.text;
  return similarity(text(a), text(b)) >= 0.7;
};

/** '(or cannot access it)' without its brackets tells nobody anything. */
const isPunctuation = ({ op, diff }: BlockChange): boolean => op === 'changed' && diff.every((piece) => piece.op === 'same' || !/[\p{L}\p{N}]/u.test(piece.text));

const firstWords = ({ after, before }: BlockChange): string => (after ?? before)!.text.toLowerCase().split(/\s+/).slice(0, 2).join(' ');

/** What went and what came in its place, where the comparison could not pair them: 'home education - if it started before 16' and 'home education'. */
const isCounterpart = (a: BlockChange, b: BlockChange): boolean =>
  ((a.op === 'removed' && b.op === 'added') || (a.op === 'added' && b.op === 'removed')) && firstWords(a) === firstWords(b) && a.context.join() === b.context.join();

export function accountOf(change: StoredChange, { from, to }: Texts = {}, isWidespread: (text: string) => boolean = () => false): Account {
  const counted = change.blocks.filter(isCounted);
  const blocks = counted.length > 0 ? counted : change.blocks;
  const [before, after] = [from && new PageText(from), to && new PageText(to)];
  const found = new Map<string, { sentence: BlockChange; passages: Set<BlockChange>; score: number; elsewhere: Elsewhere; stillGiven: string[] }>();
  const missingFrom = ({ op }: BlockChange): PageText | undefined => (op === 'added' ? before : after);
  for (const block of blocks) {
    const other = missingFrom(block);
    for (const sentence of changedSentences(block, (text) => other?.closest(text) === 1)) {
      const key = editKey(sentence);
      const known = found.get(key);
      if (known) {
        known.passages.add(block);
        continue;
      }
      found.set(key, { sentence, passages: new Set([block]), ...rank(sentence, { other: missingFrom(sentence), title: change.title, isWidespread }) });
    }
  }
  // What a page says in several places, it means everybody to see.
  const weight = ({ score, passages }: { score: number; passages: Set<BlockChange> }): number => score + 5 * Math.min(passages.size - 1, 3);
  const order = [...found.values()].sort((a, b) => weight(b) - weight(a));
  const partner = order.findIndex(({ sentence }, index) => index > 0 && isCounterpart(order[0]!.sentence, sentence));
  if (partner > 0) order.splice(1, 0, { ...order.splice(partner, 1)[0]!, score: order[0]!.score });
  const chosen: typeof order = [];
  for (const candidate of order) {
    if (chosen.length === MOST_LEADS || (chosen.length > 0 && candidate.score <= 0 && blocks.length > MOST_LEADS)) break;
    if (chosen.length > 0 && isPunctuation(candidate.sentence)) continue;
    if (!chosen.some((lead) => repeats(lead.sentence, candidate.sentence))) chosen.push(candidate);
  }
  const headings = new Map(blocks.filter(({ op, after, before: gone }) => op !== 'changed' && ['part', 'heading'].includes((after ?? gone)!.kind)).map((block) => [(block.after ?? block.before)!.text, block]));
  const section = ({ op, context }: BlockChange): Lead['section'] => {
    const heading = headings.get(context.at(-1) ?? '');
    if (!heading || heading.op !== op || op === 'changed' || op === 'moved') return undefined;
    return missingFrom(heading)?.closest(context.at(-1)!) === 1 ? undefined : op;
  };
  const shown = new Set(chosen.flatMap(({ passages }) => [...passages]));
  return {
    leads: chosen.map(({ sentence, passages, elsewhere, stillGiven }) => ({ change: sentence, under: sentence.context.at(-1), section: section(sentence), times: passages.size, elsewhere, stillGiven })),
    others: blocks.length - shown.size,
  };
}

/** The line for an event of the whole page. */
export function eventLine({ kind, redirectedTo }: StoredChange): string {
  switch (kind) {
    case 'withdrawn': return 'GOV.UK withdrew the page.';
    case 'redirected': return redirectedTo ? `The address now leads to ${redirectedTo}.` : 'The address now leads to another page.';
    case 'removed': return 'The page was removed from GOV.UK.';
    default: return 'The page is back on GOV.UK.';
  }
}

// Plain text -----------------------------------------------------------------

const marked = ({ op, text }: WordDiff): string => {
  if (op === 'same' || text.trim() === '') return text;
  const [, before, own, after] = /^(\s*)(.*?)(\s*)$/su.exec(text)!;
  return `${before}[${op}: ${own}]${after}`;
};

function plainLead({ change, under, times }: Lead): string {
  const place = under ? `${under}: ` : '';
  const often = times > 1 ? `${count(times, 'passage')}, ` : '';
  const pieces = condense(change.diff).map(marked).join('').replaceAll('][', '] [');
  if (change.op === 'moved') return `${place}[moved: ${pieces}]`;
  return `${often}${place}${pieces}`;
}

/** The account as plain text, for the downloads. */
export function plainSummary(change: StoredChange, { leads, others }: Account): string {
  if (change.kind !== 'wording') return eventLine(change);
  return [...leads.map(plainLead), ...(others > 0 ? [`and ${count(others, 'other passage')}`] : [])].join(' / ');
}

const LONGEST_TITLE = 119;
const LEAST_FOR_WORDS = 50;

/** Takes words from the kept text next to an edit, so that '3' becomes 'within 3 months'. */
function neighbours(diff: WordDiff[], index: number, direction: -1 | 1, most: number): string {
  const text = diff[index]?.op === 'same' ? diff[index].text : '';
  const found = (direction === 1 ? /^(?:\s*[^\s.;:]+){1,2}/ : /(?:[^\s.;:]+\s+){1,2}$/).exec(text)?.[0] ?? '';
  return found.length <= most ? found : '';
}

/** The leading edit in so many characters: '‘within 3 months’ became ‘within 6 months’'. */
function briefly({ change, elsewhere }: Lead, room: number): string {
  const { op, diff } = change;
  const [before, after] = [sideOf(diff, 'removed').trim(), sideOf(diff, 'added').trim()];
  const quote = (text: string, length: number): string => `‘${shorten(text.replace(/[.:;,]$/, ''), length)}’`;
  if (op === 'moved') return `Moved: ${quote(after, room - 9)}`;
  if (op !== 'changed') {
    const verb = op === 'added' ? (elsewhere === 'same' ? 'Added in another place' : 'Added') : elsewhere ? 'Removed in one place' : 'Removed';
    return `${verb}: ${quote((op === 'added' ? after : before).replaceAll(' | ', ', '), room - verb.length - 4)}`;
  }
  const edits = diff.flatMap((piece, index) => (piece.op === 'same' ? [] : [index]));
  const [first, second] = edits as [number, number | undefined];
  const isSwap = edits.length === 2 && second === first + 1;
  if (isSwap || edits.length === 1) {
    if (isSwap) {
      // As many words around the edit as fit, since 'first' to 'last' alone says little.
      for (const most of [room / 3, room / 6, 0]) {
        const [lead, rest] = [neighbours(diff, first - 1, -1, most), neighbours(diff, second! + 1, 1, most)];
        const [old, next] = [first, second!].map((index) => `${lead}${diff[index]!.text}${rest}`.replaceAll(' | ', ', ').trim());
        const text = `${quote(old!, 200)} became ${quote(next!, 200)}`;
        if (text.length <= room) return text;
      }
    } else if (diff[first]!.text.trim().length > 0) {
      const text = `‘${diff[first]!.text.trim().replace(/^[.,;:]\s*|[.,;:]$/g, '')}’`;
      const verb = diff[first]!.op === 'added' ? 'Words added' : 'Words removed';
      if (text.length + verb.length + 2 <= room && /\p{L}|\d/u.test(text)) return `${verb}: ${text}`;
    }
  }
  return `Reworded: ${quote(after.replaceAll(' | ', ', '), room - 12)}`;
}

/**
 * A title for feed readers, which cut long ones. Two sentences of a title do
 * not fit, so the leading edit stands alone. `period` goes before the name of
 * the page when the change is not news.
 */
export function briefTitle(name: string, change: StoredChange, { leads }: Account, period = ''): string {
  const start = period ? `${period}: ` : '';
  if (change.kind !== 'wording') return `${start}${shorten(name, 60)}: ${shorten(eventLine(change).replace(/\.$/, ''), 56 - start.length)}`;
  const title = `${start}${shorten(name, LONGEST_TITLE - LEAST_FOR_WORDS - 2 - start.length)}`;
  const [lead] = leads;
  if (!lead) return title;
  const room = LONGEST_TITLE - title.length - 2;
  if (lead.section && lead.under) return `${title}: ${lead.section === 'added' ? 'New section' : 'Section removed'}: ‘${shorten(lead.under, room - 19)}’`;
  return `${title}: ${briefly(lead, room)}`;
}
