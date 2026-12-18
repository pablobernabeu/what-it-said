/**
 * Cuts a changed passage into the sentences that changed. Each one keeps its
 * struck and underlined words, so that what the site quotes from a change is
 * the change itself and not an account of it.
 */

import type { BlockChange, TextBlock, WordDiff } from '../types.ts';
import { similarity } from '../words.ts';

const SENTENCE_START = /(?<=[.?!][)’'"]?\s+)(?=[\p{Lu}‘'"£(])/gu;

/** Below this likeness, a sentence that went and one that came in its place are two pieces of news. */
const SAME_SENTENCE = 0.35;

/** Offsets at which a sentence starts, and the end of the text. */
function starts(text: string): Set<number> {
  return new Set([0, ...[...text.matchAll(SENTENCE_START)].map((match) => match.index), text.length]);
}

/** One side of a comparison, spelled out again. */
export const sideOf = (diff: WordDiff[], side: 'removed' | 'added'): string =>
  diff.filter(({ op }) => op === 'same' || op === side).map(({ text }) => text).join('');

const isEdited = (diff: WordDiff[]): boolean => diff.some(({ op, text }) => op !== 'same' && /[\p{L}\p{N}]/u.test(text));

/** Cuts wherever the earlier and the later wording are both at the start of a sentence. */
function cut(diff: WordDiff[]): WordDiff[][] {
  const [before, after] = [starts(sideOf(diff, 'removed')), starts(sideOf(diff, 'added'))];
  const sentences: WordDiff[][] = [[]];
  let [left, right] = [0, 0];
  diff.forEach(({ op, text }, index) => {
    const [inBefore, inAfter] = [op !== 'added', op !== 'removed'];
    const previous = diff[index - 1];
    let from = 0;
    for (let at = 0; at < text.length; at++) {
      if (!before.has(left + (inBefore ? at : 0)) || !after.has(right + (inAfter ? at : 0))) continue;
      const replaces = at === 0 && op === 'added' && previous?.op === 'removed';
      if (replaces && similarity(previous.text, text) >= SAME_SENTENCE) continue;
      if (at > from) sentences.at(-1)!.push({ op, text: text.slice(from, at) });
      sentences.push([]);
      from = at;
    }
    sentences.at(-1)!.push({ op, text: text.slice(from) });
    if (inBefore) left += text.length;
    if (inAfter) right += text.length;
  });
  return sentences.filter((sentence) => sentence.length > 0);
}

/** Space at either end belongs to no sentence. */
function trim(diff: WordDiff[]): WordDiff[] {
  const pieces = diff.map((piece) => ({ ...piece }));
  while (pieces.length > 0 && pieces[0]!.text.trim() === '') pieces.shift();
  while (pieces.length > 0 && pieces.at(-1)!.text.trim() === '') pieces.pop();
  if (pieces.length === 0) return [];
  pieces[0]!.text = pieces[0]!.text.trimStart();
  pieces.at(-1)!.text = pieces.at(-1)!.text.trimEnd();
  return pieces;
}

function sideBlock(whole: TextBlock | undefined, text: string): TextBlock | undefined {
  if (!whole || text === '') return undefined;
  const { links = [], ...rest } = whole;
  const own = links.filter((link) => text.includes(link.text));
  return { ...rest, text, ...(own.length > 0 ? { links: own } : {}) };
}

/** A new or removed passage up to this length is quoted whole, since its sentences explain each other. */
const SHORT = 200;

/**
 * The changed sentences of a passage, each as a passage of its own. Table rows
 * stay whole. So does a passage in which no word changed but a link did.
 *
 * `stands` tells whether a sentence is found elsewhere in the other wording.
 * Where that is so for a part of a passage, the rest is quoted without it.
 */
export function changedSentences(change: BlockChange, stands: (text: string) => boolean = () => false): BlockChange[] {
  const { kind, text } = (change.after ?? change.before)!;
  if (change.op === 'moved' || kind === 'table-row' || !isEdited(change.diff)) return [change];
  if (change.op !== 'changed' && text.length <= SHORT && !cut(change.diff).some(([piece]) => stands(piece!.text))) return [change];
  return cut(change.diff)
    .filter(isEdited)
    .map((sentence): BlockChange => {
      const diff = trim(sentence);
      const before = sideBlock(change.before, sideOf(diff, 'removed').trim());
      const after = sideBlock(change.after, sideOf(diff, 'added').trim());
      return { ...change, op: before && after ? 'changed' : before ? 'removed' : 'added', before, after, diff };
    });
}

/** Cuts at a word, at the end or at the beginning. */
function clip(text: string, length: number, keep: 'start' | 'end'): string {
  if (text.length <= length) return text;
  return keep === 'start'
    ? `${text.slice(0, length + 1).replace(/[\s,.;:–-]*\s\S*$/, '')}…`
    : `…${text.slice(-length - 1).replace(/^\S*\s+/, '')}`;
}

/** Kept words on either side of an edit that a reader needs to place it. */
const CONTEXT = 64;
const LONGEST_EDIT = 220;

/** Shortens what did not change, so that the edit stays in view. An ellipsis marks each cut. */
export function condense(diff: WordDiff[], room = 260): WordDiff[] {
  const pieces = diff.map(({ op, text }): WordDiff => (op === 'same' ? { op, text } : { op, text: clip(text, LONGEST_EDIT, 'start') }));
  const length = pieces.reduce((sum, { text }) => sum + text.length, 0);
  if (length <= room) return pieces;
  return pieces.map(({ op, text }, index): WordDiff => {
    if (op !== 'same') return { op, text };
    if (index === 0) return { op, text: clip(text, CONTEXT, 'end') };
    if (index === pieces.length - 1) return { op, text: clip(text, CONTEXT, 'start') };
    return text.length <= 2 * CONTEXT ? { op, text } : { op, text: `${clip(text, CONTEXT, 'start')} ${clip(text, CONTEXT, 'end').slice(1)}` };
  });
}
