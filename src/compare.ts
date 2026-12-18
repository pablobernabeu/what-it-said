/**
 * Compares two versions of a page and lists the passages whose wording or
 * place changed.
 *
 * Identical blocks are lined up first, headings and lead-ins before all others.
 * What is left between them is checked for blocks that only moved, and the rest
 * is paired by likeness, so that an edited sentence is shown as edited and not
 * as one deletion and one addition.
 */

import { blockKey } from './blocks.ts';
import { labelBlockChange, movedLabels } from './labels.ts';
import { diffWords, likeness, similarity } from './words.ts';
import type { BlockChange, TextBlock } from './types.ts';

/** Least likeness at which two blocks in the same place count as one edited block. */
const SAME_PLACE = 0.5;
/** One figure has become another only in a sentence that is clearly the same. */
const SAME_PLACE_OTHER_FIGURES = 0.6;
/** Elsewhere on the page the evidence has to be stronger. */
const OTHER_PLACE = 0.75;
/** Shorter blocks, such as 'you are 18 or over', look like many others when they are not identical. */
const WORDS_TO_RECOGNISE_AN_EDIT = 6;

interface Placed {
  index: number;
  block: TextBlock;
  key: string;
  context: string[];
  /** The sentence that introduces the list in which an item stands. */
  lead?: string;
  /** Index of the block that this one stands under: its lead-in, else its heading, else its part. -1 for none. */
  head: number;
}

const isHeading = (block: TextBlock): boolean => block.kind === 'part' || block.kind === 'heading';
const isRunningText = (block: TextBlock): boolean => !isHeading(block) && block.kind !== 'table-row';
const opensList = (block: TextBlock | undefined): boolean =>
  block !== undefined && block.kind !== 'list-item' && isRunningText(block) && /[:–-]$/.test(block.text);
const lastSentence = (text: string): string => text.split(/(?<=[.?!])\s+/).at(-1)!;

/** Adds to each block the part, the nearest heading and the lead-in that it stands under. */
function place(blocks: TextBlock[]): Placed[] {
  let part = -1;
  let heading = -1;
  let lead = -1;
  return blocks.map((block, index) => {
    if (block.kind !== 'list-item') lead = -1;
    else if (blocks[index - 1]?.kind !== 'list-item') lead = opensList(blocks[index - 1]) ? index - 1 : -1;
    const above = block.kind === 'part' ? [] : block.kind === 'heading' ? [part] : [part, heading];
    const heads = above.filter((position) => position >= 0);
    if (block.kind === 'part') [part, heading] = [index, -1];
    else if (block.kind === 'heading' && block.level !== 1) heading = index;
    return {
      index,
      block,
      key: blockKey(block),
      context: heads.map((position) => blocks[position]!.text),
      head: lead >= 0 ? lead : (heads.at(-1) ?? -1),
      ...(lead >= 0 ? { lead: lastSentence(blocks[lead]!.text) } : {}),
    };
  });
}

/** Two versions of a block. `moved` tells that they stand in different places. */
interface Pairing {
  before: Placed | null;
  after: Placed | null;
  moved?: boolean;
  along?: number;
}

/**
 * Blocks that others stand under outweigh any number of others. Where an item
 * has crossed a heading, it is the item that moved and not the heading.
 */
const HEAD_WEIGHT = 10_000;

/** Heaviest common subsequence of identical blocks, as index pairs. */
function identicalPairs(before: Placed[], after: Placed[]): [number, number][] {
  const heads = [before, after].map((entries) => new Set(entries.map((entry) => entry.head)));
  const weight = (left: Placed, right: Placed): number =>
    isHeading(left.block) || heads[0]!.has(left.index) || heads[1]!.has(right.index) ? HEAD_WEIGHT : 1;
  const width = after.length + 1;
  const best = new Uint32Array((before.length + 1) * width);
  const paired = (i: number, j: number): number =>
    before[i]!.key === after[j]!.key ? best[(i + 1) * width + j + 1]! + weight(before[i]!, after[j]!) : 0;
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, paired(i, j));
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i]!.key === after[j]!.key && best[i * width + j] === paired(i, j)) pairs.push([i++, j++]);
    else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i++;
    else j++;
  }
  return pairs;
}

interface Gap {
  before: Placed[];
  after: Placed[];
}

function gapsBetween(before: Placed[], after: Placed[], identical: [number, number][]): Gap[] {
  const gaps: Gap[] = [];
  let i = 0;
  let j = 0;
  for (const [nextI, nextJ] of [...identical, [before.length, after.length] as const]) {
    if (nextI > i || nextJ > j) gaps.push({ before: before.slice(i, nextI), after: after.slice(j, nextJ) });
    i = nextI + 1;
    j = nextJ + 1;
  }
  return gaps;
}

const wordCount = (text: string): number => text.split(' ').length;

/** How much the surroundings of two blocks agree. Decides between several blocks with the same words. */
const agreement = (left: Placed, right: Placed): number =>
  (left.lead === right.lead ? 4 : 0) + (left.context.at(-1) === right.context.at(-1) ? 2 : 0) + (left.context[0] === right.context[0] ? 1 : 0);

/** Takes out the blocks that stand elsewhere on the page with the same words and links. */
function takeMoves(gaps: Gap[]): { gaps: Gap[]; moves: Pairing[] } {
  const waiting = new Map<string, Placed[]>();
  for (const entry of gaps.flatMap((gap) => gap.after)) waiting.set(entry.key, [...(waiting.get(entry.key) ?? []), entry]);
  const taken = new Set<Placed>();
  const moves: Pairing[] = [];
  for (const before of gaps.flatMap((gap) => gap.before)) {
    const candidates = (waiting.get(before.key) ?? []).filter((candidate) => !taken.has(candidate));
    if (candidates.length === 0) continue;
    const after = candidates.reduce((best, candidate) => (agreement(before, candidate) > agreement(before, best) ? candidate : best));
    taken.add(before).add(after);
    moves.push({ before, after, moved: true });
  }
  const left = (entries: Placed[]): Placed[] => entries.filter((entry) => !taken.has(entry));
  return { gaps: gaps.map((gap) => ({ before: left(gap.before), after: left(gap.after) })), moves };
}

/** A section or a list that moved as a whole is one move, that of its heading or lead-in. */
function foldMoves(moves: Pairing[]): Pairing[] {
  const byPlace = new Map(moves.map((move) => [`${move.before!.index} ${move.after!.index}`, move]));
  const headOf = (move: Pairing): Pairing | undefined => byPlace.get(`${move.before!.head} ${move.after!.head}`);
  return moves.filter((move) => {
    let top = headOf(move);
    if (!top) return true;
    for (let above = headOf(top); above; above = headOf(above)) top = above;
    top.along = (top.along ?? 0) + 1;
    return false;
  });
}

/** True when the same words were only split into other paragraphs. */
function onlyResplit(gap: Gap): boolean {
  const joined = (entries: Placed[]): string =>
    blockKey({
      kind: 'paragraph',
      text: entries.map((entry) => entry.block.text).join(' '),
      links: entries.flatMap((entry) => entry.block.links ?? []),
    });
  return gap.before.length > 0 && gap.after.length > 0 && joined(gap.before) === joined(gap.after);
}

/**
 * Cuts a paragraph before and after a sentence it holds. Each link goes to the
 * piece with its words. If one has no place, the paragraph stays whole.
 */
function cutAround(entry: Placed, sentence: string): Placed[] {
  const { text, links = [], ...rest } = entry.block;
  const start = text.indexOf(sentence);
  const end = start + sentence.length;
  const opens = start === 0 || /[.!?:] $/.test(text.slice(0, start));
  const closes = end === text.length || (/[.!?:]$/.test(sentence) && text[end] === ' ');
  if (start < 0 || text === sentence || !opens || !closes) return [entry];
  const waiting = [...links];
  const pieces = [text.slice(0, start).trimEnd(), sentence, text.slice(end).trimStart()]
    .filter((piece) => piece !== '')
    .map((piece): Placed => {
      const own: typeof links = [];
      let from = 0;
      while (waiting[0] && piece.indexOf(waiting[0].text, from) >= 0) {
        from = piece.indexOf(waiting[0].text, from) + waiting[0].text.length;
        own.push(waiting.shift()!);
      }
      const block: TextBlock = { ...rest, text: piece, ...(own.length > 0 ? { links: own } : {}) };
      return { ...entry, block, key: blockKey(block) };
    });
  return waiting.length > 0 ? [entry] : pieces;
}

function cutLike(entries: Placed[], others: Placed[]): Placed[] {
  const sentences = others.filter(({ block }) => isRunningText(block)).map(({ block }) => block.text);
  return entries.flatMap((entry) =>
    isRunningText(entry.block)
      ? sentences.reduce((pieces, sentence) => pieces.flatMap((piece) => cutAround(piece, sentence)), [entry])
      : [entry],
  );
}

/**
 * A sentence that only got a paragraph of its own, or lost it, has not changed,
 * whatever happened to the sentences around it.
 */
function withoutResplits(gap: Gap): Gap {
  const before = cutLike(gap.before, gap.after);
  const after = cutLike(gap.after, before);
  const unchanged = new Set<Placed>();
  for (const left of before) {
    const right = after.find((entry) => entry.key === left.key && !unchanged.has(entry));
    if (right) unchanged.add(left).add(right);
  }
  return {
    before: before.filter((entry) => !unchanged.has(entry)),
    after: after.filter((entry) => !unchanged.has(entry)),
  };
}

const yearsIn = (text: string): string => (text.match(/\b(?:19|20)\d{2}\b/g) ?? []).join(' ');

/**
 * Likeness of two table rows, which are known by their first cell. Rows for
 * different years look alike, but the rate of 2025 has not become that of 2026:
 * one row went and another came.
 */
function rowLikeness(before: string, after: string): number {
  const [[first, ...cells], [second, ...otherCells]] = [before.split(' | '), after.split(' | ')];
  const named = first !== '' && first === second;
  const sameCells = cells.join(' | ') === otherCells.join(' | ');
  if (!named && yearsIn(first!) !== yearsIn(second!)) return sameCells ? 0.9 : 0;
  return named ? Math.max(similarity(before, after), 0.9) : similarity(before, after);
}

const figuresIn = (text: string): string[] => text.match(/\d[\d,.]*\d|\d/g) ?? [];

/** Likeness of two blocks. Headings, table rows and running text are never versions of one another. */
function blockLikeness(before: TextBlock, after: TextBlock): number {
  if (before.text === after.text) return 1;
  const isRow = (block: TextBlock): boolean => block.kind === 'table-row';
  if (isHeading(before) !== isHeading(after) || isRow(before) !== isRow(after)) return 0;
  if (isRow(before)) return rowLikeness(before.text, after.text);
  const alike = likeness(before.text, after.text);
  const [old, latest] = [figuresIn(before.text), figuresIn(after.text)];
  const otherFigures = old.length > 0 && latest.length > 0 && !old.some((figure) => latest.includes(figure));
  return otherFigures && alike < SAME_PLACE_OTHER_FIGURES ? 0 : alike;
}

/** Pairs the blocks of one gap in order, at the greatest total likeness. */
function pairWithin(gap: Gap): Pairing[] {
  const { before, after } = gap;
  const width = after.length + 1;
  const scores = before.map((left) => after.map((right) => blockLikeness(left.block, right.block)));
  const best = new Float64Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      const score = scores[i]![j]!;
      const paired = score >= SAME_PLACE ? best[(i + 1) * width + j + 1]! + score : 0;
      best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, paired);
    }
  }
  const pairs: Pairing[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    const here = best[i * width + j]!;
    const score = scores[i]?.[j] ?? 0;
    if (i < before.length && j < after.length && score >= SAME_PLACE && here === best[(i + 1) * width + j + 1]! + score) {
      pairs.push({ before: before[i++]!, after: after[j++]! });
    } else if (i < before.length && (j === after.length || here === best[(i + 1) * width + j]!)) {
      pairs.push({ before: before[i++]!, after: null });
    } else {
      pairs.push({ before: null, after: after[j++]! });
    }
  }
  return pairs;
}

/** Joins a deletion and an addition in different places when one is clearly an edit of the other. */
function pairAcross(pairs: Pairing[]): Pairing[] {
  const removed = pairs.flatMap(({ before, after }) => (before && !after ? [before] : []));
  const partnerOf = new Map<Placed, Placed>();
  const joined = new Set<Placed>();
  for (const { before, after } of pairs) {
    if (before || !after) continue;
    const long = wordCount(after.block.text) >= WORDS_TO_RECOGNISE_AN_EDIT;
    let best: Placed | undefined;
    let bestScore = long ? OTHER_PLACE : 1;
    for (const left of removed) {
      if (joined.has(left)) continue;
      const score = blockLikeness(left.block, after.block);
      if (score >= bestScore && (long || left.block.text === after.block.text)) [best, bestScore] = [left, score];
    }
    if (!best) continue;
    joined.add(best);
    partnerOf.set(after, best);
  }
  return pairs.flatMap((pair): Pairing[] => {
    if (pair.before && !pair.after && joined.has(pair.before)) return [];
    const partner = pair.after && !pair.before ? partnerOf.get(pair.after) : undefined;
    return partner ? [{ before: partner, after: pair.after, moved: true }] : [pair];
  });
}

/** Finds out whether two blocks stand under the same heading or lead-in, edited or not. */
function placeFinder(pairs: Pairing[]): (left: Placed, right: Placed) => boolean {
  const counterpart = new Map<number, number>([[-1, -1]]);
  for (const { before, after } of pairs) if (before && after) counterpart.set(before.index, after.index);
  return (left, right) =>
    counterpart.get(left.head) === right.head || (left.lead === right.lead && left.context.join('\n') === right.context.join('\n'));
}

/**
 * Blocks that kept their place in the order but now stand under another heading
 * or lead-in, where that gives them another sense: 'students' under a new line
 * 'You cannot claim if:'. The new line alone would not tell what it applies to.
 */
function underNewHeads(identical: Pairing[], samePlace: (left: Placed, right: Placed) => boolean): Pairing[] {
  return identical.flatMap((pair) => {
    const [left, right] = [pair.before!, pair.after!];
    if (isHeading(left.block) || samePlace(left, right)) return [];
    const otherSense = movedLabels({ op: 'moved', ...placesOf(left, right), before: left.block, after: right.block, diff: [] }).length > 0;
    return otherSense ? [{ ...pair, moved: true }] : [];
  });
}

/** Puts the moves where the passages stand now. */
function inOrder(pairs: Pairing[], moves: Pairing[]): Pairing[] {
  const ordered = [...pairs];
  for (const move of moves) {
    const next = ordered.findIndex(({ after }) => after !== null && after.index > move.after!.index);
    ordered.splice(next === -1 ? ordered.length : next, 0, move);
  }
  return ordered;
}

const placesOf = (left: Placed, right: Placed): Pick<BlockChange, 'context' | 'contextBefore' | 'lead' | 'leadBefore'> => ({
  context: right.context,
  contextBefore: left.context,
  lead: right.lead,
  leadBefore: left.lead,
});

function toChange({ before: left, after: right, moved, along }: Pairing, samePlace: boolean, elsewhere: boolean): BlockChange {
  const before = left?.block;
  const after = right?.block;
  const own = (right ?? left)!;
  const op = !before ? 'added' : !after ? 'removed' : moved && before.text === after.text ? 'moved' : 'changed';
  // Under the same heading or lead-in, edited or not, the place has nothing to add: the edit of the heading is a change of its own.
  const places =
    !left || !right || (samePlace && op !== 'moved') ? { context: own.context, lead: own.lead } : placesOf(samePlace ? right : left, right);
  const change: Omit<BlockChange, 'labels'> = {
    op,
    ...(Object.fromEntries(Object.entries(places).filter(([, value]) => value !== undefined)) as typeof places),
    ...(along ? { along } : {}),
    ...(elsewhere ? { elsewhere } : {}),
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    diff:
      before && after
        ? diffWords(before.text, after.text)
        : before
          ? [{ op: 'removed', text: before.text }]
          : [{ op: 'added', text: after!.text }],
  };
  return { ...change, labels: labelBlockChange(change) };
}

/** The only part of a guide repeats the title of the page, and then both change as one. */
function withoutRepeatedTitle(changes: BlockChange[]): BlockChange[] {
  const title = changes.find((change) => change.op === 'changed' && change.after?.level === 1);
  return changes.filter(
    (change) => change === title || change.after?.kind !== 'part' || change.before?.text !== title?.before?.text || change.after.text !== title?.after?.text,
  );
}

/** Returns nothing when the paragraphs of a page were only split in another way. */
export function compareBlocks(before: TextBlock[], after: TextBlock[]): BlockChange[] {
  const [old, latest] = [place(before), place(after)];
  const positions = identicalPairs(old, latest);
  const identical = positions.map(([i, j]): Pairing => ({ before: old[i]!, after: latest[j]! }));
  const { gaps, moves } = takeMoves(gapsBetween(old, latest, positions));
  const pairs = pairAcross(gaps.filter((gap) => !onlyResplit(gap)).map(withoutResplits).flatMap(pairWithin));
  const samePlace = placeFinder([...identical, ...moves, ...pairs]);
  const all = inOrder(pairs, [...foldMoves(moves), ...underNewHeads(identical, samePlace)]);

  const texts = { before: new Set(before.map((block) => block.text)), after: new Set(after.map((block) => block.text)) };
  const changes = all.map((pair) => {
    const { before: left, after: right } = pair;
    const stands = left && !right ? texts.after.has(left.block.text) : !left && texts.before.has(right!.block.text);
    return toChange(pair, !left || !right || samePlace(left, right), stands);
  });
  return withoutRepeatedTitle(changes);
}
