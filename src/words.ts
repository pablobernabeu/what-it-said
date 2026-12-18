/** Word-by-word comparison of two passages. */

import type { WordDiff } from './types.ts';

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const NUMBER = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;

/**
 * Units that a reader takes in at once stay whole, so that a change from
 * £1,234.56 to £1,334.56 is not shown as a change of one digit. Longer forms
 * come first.
 */
const TOKEN = new RegExp(
  [
    String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`, // email addresses
    String.raw`(?:https?:\/\/|www\.)[^\s|]*[^\s|.,;:)]`, // web addresses
    String.raw`\d{1,2} (?:${MONTHS})(?: \d{4})?\b`, // dates
    String.raw`(?:${MONTHS}) \d{4}\b`,
    String.raw`(?:19|20)\d{2} to (?:19|20)\d{2}\b`, // tax and academic years
    String.raw`\+?\d[\d ]{7,}\d\b`, // telephone numbers
    String.raw`\d{1,2}(?:[:.]\d{2})?(?:am|pm)\b`, // clock times
    String.raw`[£€$]${NUMBER}(?: ?(?:million|billion)\b|[kmp]\b)?`, // amounts
    String.raw`${NUMBER}(?:%| per cent\b)`, // percentages
    String.raw`\d+\.\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?`, // other numbers
    String.raw`[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*`, // words
    String.raw`\s+`,
    String.raw`.`,
  ].join('|'),
  'gu',
);

export function tokenise(text: string): string[] {
  return text.match(TOKEN) ?? [];
}

const isWord = (token: string): boolean => /[\p{L}\p{N}]/u.test(token);

/** The border between two cells of a table row. */
const CELL = '|';

/** Words and cell borders decide the alignment. Spaces and punctuation follow them. */
function weight(token: string): number {
  if (isWord(token) || token === CELL) return 100 + Math.min(token.length, 10);
  return token.trim() === '' ? 1 : 5;
}

type Run = { op: 'same'; tokens: string[] } | { op: 'edit'; removed: string[]; added: string[] };

/** Heaviest common subsequence, as alternating runs of kept and edited tokens. */
function align(before: string[], after: string[]): Run[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }

  const rows = endBefore - start;
  const columns = endAfter - start;
  const width = columns + 1;
  const best = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const skip = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);
      const token = before[start + i]!;
      const match = token === after[start + j] ? best[(i + 1) * width + j + 1]! + weight(token) : 0;
      best[i * width + j] = Math.max(skip, match);
    }
  }

  const runs: Run[] = [];
  const keep = (token: string): void => {
    const last = runs.at(-1);
    if (last?.op === 'same') last.tokens.push(token);
    else runs.push({ op: 'same', tokens: [token] });
  };
  const edit = (side: 'removed' | 'added', token: string): void => {
    let last = runs.at(-1);
    if (last?.op !== 'edit') runs.push((last = { op: 'edit', removed: [], added: [] }));
    last[side].push(token);
  };

  for (let i = 0; i < start; i++) keep(before[i]!);
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    const token = before[start + i];
    const here = best[i * width + j]!;
    if (i < rows && j < columns && token === after[start + j] && here === best[(i + 1) * width + j + 1]! + weight(token!)) {
      keep(token!);
      i++;
      j++;
    } else if (i < rows && (j === columns || here === best[(i + 1) * width + j]!)) {
      edit('removed', token!);
      i++;
    } else {
      edit('added', after[start + j]!);
      j++;
    }
  }
  for (let k = endBefore; k < before.length; k++) keep(before[k]!);
  return runs;
}

const countWords = (tokens: string[]): number => tokens.filter(isWord).length;

/**
 * Kept words between two edits are only noise when they are few and short.
 * 'the' alone between two rewritten phrases helps nobody.
 */
function isIsland(tokens: string[], previous: Run, next: Run): boolean {
  if (tokens.includes(CELL)) return false;
  const words = tokens.filter(isWord);
  if (words.length === 0) return tokens.every((token) => token.trim() === '') || tokens.length <= 2;
  if (words.some((word) => /\d/.test(word))) return false;
  const size = (run: Run): number => (run.op === 'edit' ? Math.max(countWords(run.removed), countWords(run.added)) : 0);
  if (words.length === 1 && words[0]!.length <= 3) return size(previous) + size(next) >= 3;
  return words.length <= 2 && size(previous) >= 3 * words.length && size(next) >= 3 * words.length;
}

function mergeIslands(runs: Run[]): Run[] {
  const merged: Run[] = [];
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    const previous = merged.at(-1);
    const next = runs[i + 1];
    if (run.op === 'same' && previous?.op === 'edit' && next?.op === 'edit' && isIsland(run.tokens, previous, next)) {
      previous.removed.push(...run.tokens, ...next.removed);
      previous.added.push(...run.tokens, ...next.added);
      i++;
    } else {
      merged.push(run);
    }
  }
  return merged;
}

/**
 * The kept and removed pieces together spell the earlier text exactly, and the
 * kept and added pieces the later one. Within an edit the removal comes first.
 */
export function diffWords(before: string, after: string): WordDiff[] {
  const pieces: WordDiff[] = [];
  const add = (op: WordDiff['op'], tokens: string[]): void => {
    if (tokens.length > 0) pieces.push({ op, text: tokens.join('') });
  };
  for (const run of mergeIslands(align(tokenise(before), tokenise(after)))) {
    if (run.op === 'same') {
      add('same', run.tokens);
    } else {
      add('removed', run.removed);
      add('added', run.added);
    }
  }
  return pieces;
}

const FIGURE = '0';

/** Lower-case words, with one mark for every figure. */
const comparableWords = (text: string): string[] =>
  tokenise(text.toLowerCase()).filter(isWord).map((word) => (/\d/.test(word) ? FIGURE : word.replaceAll("'", '’')));

/** The words that two lists share, whatever their order, by weight. */
function sharedWeight(before: string[], after: string[], weigh: (word: string) => number): number {
  const counts = new Map<string, number>();
  for (const word of before) counts.set(word, (counts.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of after) {
    const count = counts.get(word) ?? 0;
    if (count === 0) continue;
    shared += weigh(word);
    counts.set(word, count - 1);
  }
  return shared;
}

/**
 * How much two passages have in common, from 0 to 1, by the share of words in
 * both. Figures count as equal to one another, because a passage in which only
 * the amounts were updated is the same passage.
 */
export function similarity(before: string, after: string): number {
  const left = comparableWords(before);
  const right = comparableWords(after);
  if (left.length === 0 || right.length === 0) return 0;
  return (2 * sharedWeight(left, right, () => 1)) / (left.length + right.length);
}

/** Words that any two sentences about the same page may share. */
const COMMON_WORDS = new Set(
  (
    'a an the and or of to in on at by for from with as than then that this these those it its is are was were be been being ' +
    'you your you’re you’ll you’ve they their them they’re they’ll he she his her we us our who which what when where how if so but ' +
    'can may must should will would could do does did have has had get gets need not no all any some other also only more most before after about'
  ).split(' '),
);
const weightOf = (word: string): number => (word === FIGURE ? 0.5 : COMMON_WORDS.has(word) ? 0.25 : 1);

/** The weight of the longest sequence of words that both lists hold in the same order. */
function orderedWeight(before: string[], after: string[]): number {
  let row = new Float64Array(after.length + 1);
  for (const word of before) {
    const next = new Float64Array(after.length + 1);
    for (let j = 0; j < after.length; j++) {
      next[j + 1] = Math.max(next[j]!, row[j + 1]!, word === after[j] ? row[j]! + weightOf(word) : 0);
    }
    row = next;
  }
  return row[after.length]!;
}

/**
 * Whether one passage is an edited version of the other, from 0 to 1. Shared
 * words alone are weak evidence, since 'You’ll pay back 1% for every £100 you
 * earn' and 'If you earn over £80,000 you’ll pay it all back' have most of
 * their short words in common. Half of the measure therefore asks for the same
 * words in the same order, and words that stand everywhere weigh little in it.
 */
export function likeness(before: string, after: string): number {
  const left = comparableWords(before);
  const right = comparableWords(after);
  if (left.length === 0 || right.length === 0) return 0;
  const total = [...left, ...right].reduce((sum, word) => sum + weightOf(word), 0);
  return (similarity(before, after) + (2 * orderedWeight(left, right)) / total) / 2;
}
