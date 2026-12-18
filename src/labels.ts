/**
 * Labels for one changed passage, made by rules.
 *
 * The facts of the earlier and the later wording are compared as two bags, so
 * a fact that only moved within the passage is no change. What is left over on
 * either side is then judged as an adviser would judge it: a lost 'must' always
 * counts, whereas 'You can apply online' and 'Apply online' come to the same.
 */

import { isSignpost, opensWithInstruction, readPassage, isContactLine, TIME_WORDS } from './passage-facts.ts';
import type { PassageFact } from './passage-facts.ts';
import type { BlockChange, ChangeLabel, TextBlock } from './types.ts';
import { similarity } from './words.ts';

type UnlabelledChange = Omit<BlockChange, 'labels'>;

/** Facts found on one side only, after harmless differences are set aside. */
interface FactDifference {
  removed: PassageFact[];
  added: PassageFact[];
}

const ORDER: ChangeLabel[] = ['amount', 'date', 'obligation', 'condition', 'negation', 'contact', 'link', 'wording'];

/** Least likeness at which two sentences count as versions of each other. */
const SAME_SENTENCE = 0.35;

interface Sentence {
  text: string;
  start: number;
  /** It has no counterpart on the other side. */
  whole: boolean;
}

interface SideFact extends PassageFact {
  whole: boolean;
  /** It lies in the part of the passage that was edited. */
  edited: boolean;
}

function splitSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  let start = 0;
  for (const match of text.matchAll(/(?<=[.?!][)’'"]?)\s+(?=[\p{Lu}‘'"£(])/gu)) {
    sentences.push({ text: text.slice(start, match.index), start, whole: true });
    start = match.index + match[0].length;
  }
  sentences.push({ text: text.slice(start), start, whole: true });
  return sentences.filter((sentence) => sentence.text !== '');
}

/** Marks the sentences that are versions of each other, the most alike first. */
function pairSentences(before: Sentence[], after: Sentence[]): void {
  const candidates = before
    .flatMap((left) => after.map((right) => ({ left, right, score: left.text === right.text ? 2 : similarity(left.text, right.text) })))
    .filter((pair) => pair.score >= SAME_SENTENCE)
    .sort((a, b) => b.score - a.score);
  for (const { left, right } of candidates) {
    if (left.whole && right.whole) left.whole = right.whole = false;
  }
}

/** The stretches of one side that the word comparison marks as edited. */
function editedSpans(change: UnlabelledChange, op: 'removed' | 'added'): [number, number][] {
  const spans: [number, number][] = [];
  let at = 0;
  for (const piece of change.diff) {
    if (piece.op !== 'same' && piece.op !== op) continue;
    if (piece.op === op) spans.push([at, at + piece.text.length]);
    at += piece.text.length;
  }
  return spans;
}

function readSide(change: UnlabelledChange, sentences: Sentence[], op: 'removed' | 'added'): SideFact[] {
  const block = op === 'removed' ? change.before : change.after;
  if (!block) return [];
  const spans = editedSpans(change, op);
  const edited = (fact: PassageFact): boolean => spans.some(([from, to]) => fact.start < to && fact.end > from);
  if (isContactLine(block.text, change.context)) {
    return readPassage(block.text, change.context).map((fact) => ({ ...fact, whole: change.op !== 'changed', edited: true }));
  }
  const bare = (text: string): string => text.replace(/[.?!]$/, '');
  return sentences.flatMap((sentence) => {
    // A sentence that is all link, such as 'Apply for an ETA', is a button in words.
    const signpost = isSignpost(sentence.text) || (block.links ?? []).some((link) => bare(link.text) === bare(sentence.text));
    const facts = readPassage(sentence.text, change.context)
      .filter((fact) => !signpost || fact.label === 'amount' || fact.label === 'date' || fact.label === 'contact')
      .map((fact) => ({ ...fact, start: fact.start + sentence.start, end: fact.end + sentence.start }));
    if (sentence.whole && !signpost && opensWithInstruction(sentence.text)) {
      facts.unshift({ label: 'obligation', value: 'instruction', text: sentence.text, start: sentence.start, end: sentence.start + sentence.text.length });
    }
    return facts.map((fact) => ({ ...fact, whole: sentence.whole, edited: edited(fact) }));
  });
}

/** Removes from both lists the facts that they share, the unedited ones first. */
function bagDifference(before: SideFact[], after: SideFact[]): [SideFact[], SideFact[]] {
  const key = (fact: PassageFact): string => `${fact.label} ${fact.value}`;
  const byKey = (facts: SideFact[]): Map<string, SideFact[]> => {
    const groups = new Map<string, SideFact[]>();
    for (const fact of [...facts].sort((a, b) => Number(b.edited) - Number(a.edited))) groups.set(key(fact), [...(groups.get(key(fact)) ?? []), fact]);
    return groups;
  };
  const [left, right] = [byKey(before), byKey(after)];
  const surplus = (own: Map<string, SideFact[]>, other: Map<string, SideFact[]>): SideFact[] =>
    [...own].flatMap(([name, facts]) => facts.slice(0, Math.max(0, facts.length - (other.get(name)?.length ?? 0)))).sort((a, b) => a.start - b.start);
  return [surplus(left, right), surplus(right, left)];
}

const isHeading = (block: TextBlock): boolean => block.kind === 'heading' || block.kind === 'part';

const count = (text: string, pattern: RegExp): number => [...text.matchAll(pattern)].length;

/** Words that take the place of a fact word without a change of meaning. */
const STAND_INS: { label: PassageFact['label']; values: string[]; words: RegExp }[] = [
  { label: 'obligation', values: ['entitled'], words: /\b(?:can|eligible|qualif(?:y|ies)|rights? to)\b/giu },
  { label: 'obligation', values: ['right'], words: /\b(?:can|eligible|qualif(?:y|ies)|entitled)\b/giu },
  { label: 'condition', values: ['eligible'], words: /\bentitled\b|\brights? to\b/giu },
  { label: 'condition', values: ['if'], words: /\b(?:when|where|once|whether|in case|should you)\b/giu },
  { label: 'negation', values: ['not'], words: /\b(?:unable|unless|fail(?:s|ed)? to|refused?|free|exempt|other than|instead of)\b/giu },
];

const isLeadIn = (block: TextBlock | undefined): boolean => /^[^.]*:$/.test(block?.text ?? '');

const sameNumber = (a: PassageFact, b: PassageFact): boolean =>
  a.value.startsWith('£') && b.value.startsWith('£') && a.value.split('/')[0] === b.value.split('/')[0] && a.value.includes('/') !== b.value.includes('/');

const STRONG_MODALS = new Set(['can', 'cannot', 'must', 'should']);
const DEADLINES = new Set(['within', 'until', 'by', 'from', 'before date', 'after date']);

/** Sets aside the differences that change nothing for the reader. */
function settle(change: UnlabelledChange, removed: SideFact[], added: SideFact[]): [SideFact[], SideFact[]] {
  const texts = { removed: change.before?.text ?? '', added: change.after?.text ?? '' };
  const dropped = new Set<SideFact>();
  const left = (facts: SideFact[]): SideFact[] => facts.filter((fact) => !dropped.has(fact));
  const heading = [change.before, change.after].every((block) => !block || isHeading(block));

  for (const one of removed) {
    const same = left(added).find((other) => sameNumber(one, other));
    if (same) dropped.add(one).add(same);
  }

  for (const [own, other, ownText, otherText] of [
    [removed, added, texts.removed, texts.added],
    [added, removed, texts.added, texts.removed],
  ] as const) {
    for (const { label, values, words } of STAND_INS) {
      let spare = Math.max(0, count(otherText, words) - count(ownText, words));
      for (const fact of own) {
        if (spare > 0 && !fact.whole && fact.label === label && values.includes(fact.value)) {
          dropped.add(fact);
          spare--;
        }
      }
    }
    // 'Unless you tell us' and 'if you do not tell us' are the same condition.
    const unless = own.find((fact) => fact.value === 'unless');
    const condition = other.find((fact) => fact.value === 'if');
    const negation = count(otherText, /\b(?:not|cannot|never)\b|n['’]t\b/giu) > count(ownText, /\b(?:not|cannot|never)\b|n['’]t\b/giu);
    if (unless && condition && negation) {
      dropped.add(unless).add(condition);
      for (const fact of other) if (fact.label === 'negation') dropped.add(fact);
    }
  }

  for (const [own, other] of [[removed, added], [added, removed]] as const) {
    const rivals = (wanted: (fact: SideFact) => boolean): boolean => left(other).some(wanted);
    for (const fact of left(own)) {
      if (heading) {
        // A new heading announces, and the rule stands below it. 'Who cannot apply' does lay down something,
        // and a figure or a strong modal verb is news where it gives way to another.
        const strong = (one: SideFact): boolean => one.label === 'obligation' && STRONG_MODALS.has(one.value);
        const figure = fact.label === 'amount' || fact.label === 'date';
        const denial = (fact.label === 'negation' || fact.value === 'cannot') && (!fact.whole || !own.some((one) => one.value === 'if'));
        const news = denial || (figure && rivals((rival) => rival.label === fact.label)) || (strong(fact) && rivals(strong));
        if (!news) dropped.add(fact);
        continue;
      }
      if (fact.whole) {
        // 'Over £20,000' is one fact, and the amount stands for it.
        const figure = left(own).some((next) => ['amount', 'date'].includes(next.label) && next.start - fact.end === 1);
        if (['more than', 'less than'].includes(fact.value) || (figure && ['up to', 'at least'].includes(fact.value))) dropped.add(fact);
        // 'They’ll either:' only opens a list.
        if (fact.value === 'will' && isLeadIn(own === removed ? change.before : change.after)) dropped.add(fact);
        continue;
      }
      const weakModal = fact.label === 'obligation' && ['can', 'cannot', 'will'].includes(fact.value);
      if (weakModal && !rivals((rival) => rival.label === 'obligation' && rival.value !== fact.value)) dropped.add(fact);
      if (TIME_WORDS.has(fact.value) && !rivals((rival) => TIME_WORDS.has(rival.value))) dropped.add(fact);
      if (DEADLINES.has(fact.value) && !rivals((rival) => DEADLINES.has(rival.value))) dropped.add(fact);
    }
  }
  return [left(removed), left(added)];
}

/** Headings under which an item is a requirement even if it is only a link. */
const REQUIREMENT_HEADING = /\beligib|\bwhat (?:you['’]ll need|you need)\b|\byou['’]ll need\b|\bdocuments\b|\bevidence\b|\brequirements?\b|\bexempt|\bexceptions?\b|\bqualif|\b(?:when|who|if) you can\b|\bwho (?:can|must)\b/i;

/** Lead-ins whose items are criteria or duties: 'You qualify if you:', 'You must:', 'You cannot use this if the person was:'. */
const REQUIREMENT_LEAD =
  /\b(?:if|unless|whether|except|only|who|whose|must|should|cannot|not|prove|qualif\w*|eligible|includ(?:e|ing) (?:your|the)|one of the following|(?:(?:you|they)(?:['’]ll| will)?(?: also)? need))\b[^,]*[:–-]$/iu;
/** 'If you need a form you can:' opens a choice, whatever the case. */
const CHOICE_LEAD = /\b(?:you|they) (?:can|could)(?: also| either)*:$/iu;
/** Lead-ins to a list of places to turn to or of things to read. */
const POINTER_LEAD =
  /\b(?:information|advice|guidance|details) (?:[\p{L}’]+ ){0,8}?(?:from|about|on|including|by)\b[^,]*:$|\b(?:help|support) (?:[\p{L}’]+ ){0,8}?from:$|\bfind out\b[^,]*:$/iu;

/**
 * 'Income Support' says nothing by itself, but an item of a list is mostly one
 * of the things that somebody must have, may do or is judged by. An item with
 * a link tends to lead to another page instead, unless its list says otherwise.
 */
function isListedCondition(change: UnlabelledChange): boolean {
  const block = change.op === 'removed' || change.op === 'added' ? (change.before ?? change.after) : undefined;
  if (block?.kind !== 'list-item' || isSignpost(block.text)) return false;
  const { lead = '', context } = change;
  if (POINTER_LEAD.test(lead) || isSignpost(lead)) return false;
  if ((block.links ?? []).length === 0) return true;
  return lead === '' ? context.some((title) => REQUIREMENT_HEADING.test(title)) : REQUIREMENT_LEAD.test(lead) && !CHOICE_LEAD.test(lead);
}

/** The facts that differ between the two wordings of one passage. */
export function changedFacts(change: UnlabelledChange): FactDifference {
  const before = splitSentences(change.before?.text ?? '');
  const after = splitSentences(change.after?.text ?? '');
  pairSentences(before, after);
  const [removed, added] = settle(change, ...bagDifference(readSide(change, before, 'removed'), readSide(change, after, 'added')));
  const strip = ({ label, value, text, start, end }: SideFact): PassageFact => ({ label, value, text, start, end });
  return { removed: removed.map(strip), added: added.map(strip) };
}

type Places = Pick<BlockChange, 'context' | 'contextBefore' | 'lead' | 'leadBefore'>;

const CASES = new Set(['if', 'unless', 'only', 'except']);

/** What the headings and the lead-in above a passage lay down for everything below them. */
function readHeads(heads: string[]): { denies: boolean; modals: Set<string>; limits: boolean } {
  const facts = heads.flatMap((head) => {
    const own = readPassage(head);
    const condition = own.find((fact) => fact.value === 'if' || fact.value === 'unless')?.start ?? Infinity;
    // 'If you do not have a passport' names a case. It denies nothing.
    return own.filter((fact) => fact.label === 'condition' || fact.start < condition);
  });
  return {
    denies: facts.some((fact) => fact.label === 'negation'),
    modals: new Set(facts.filter((fact) => STRONG_MODALS.has(fact.value)).map((fact) => fact.value)),
    limits: facts.some((fact) => CASES.has(fact.value)),
  };
}

/**
 * The labels for a passage that moved to another heading or another list. The
 * same words under 'You can claim if:' and under 'You cannot claim if:' say
 * opposite things, and under 'Overview' and 'How to apply' they do not.
 */
function placeLabels({ context, contextBefore = context, lead, leadBefore }: Places): ChangeLabel[] {
  const before = readHeads([...contextBefore, ...(leadBefore === undefined ? [] : [leadBefore])]);
  const after = readHeads([...context, ...(lead === undefined ? [] : [lead])]);
  // A modal verb on one side only tells little: 'Who can apply' comes to the same as 'Applying'.
  const otherModal = before.modals.size > 0 && after.modals.size > 0 && ![...before.modals].some((modal) => after.modals.has(modal));
  return [
    ...(otherModal ? (['obligation'] as const) : []),
    ...(before.limits === after.limits ? [] : (['condition'] as const)),
    ...(before.denies === after.denies ? [] : (['negation'] as const)),
  ];
}

/**
 * The labels that a passage owes to its new place alone. A heading with an 'if'
 * says little about a line of an address, a row of a table, a sentence that
 * names its own case or one that was rewritten together with its heading.
 */
export function movedLabels(change: UnlabelledChange): ChangeLabel[] {
  const block = (change.after ?? change.before)!;
  if (!change.contextBefore || isHeading(block) || isContactLine(block.text, change.context)) return [];
  const statement = block.kind === 'list-item' || /[.:?!]$/.test(block.text);
  const depends = change.op === 'moved' && statement && !/\b(?:if|unless)\b/i.test(block.text);
  return placeLabels(change).filter((label) => label !== 'condition' || depends);
}

function linksDiffer(change: UnlabelledChange): boolean {
  const addresses = (block: TextBlock | undefined): string =>
    (block?.links ?? []).map((link) => link.href.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '')).sort().join('\n');
  return addresses(change.before) !== addresses(change.after);
}

export function labelBlockChange(change: UnlabelledChange): ChangeLabel[] {
  const { removed, added } = changedFacts(change);
  const labels = new Set<ChangeLabel>([...removed, ...added].map((fact) => fact.label));
  for (const label of movedLabels(change)) labels.add(label);
  if (labels.size === 0 && isListedCondition(change)) labels.add('condition');
  const explained = labels.size > 0;
  if (linksDiffer(change)) labels.add('link');
  if (!explained && (labels.size === 0 || change.op === 'moved' || change.diff.some((piece) => piece.op !== 'same'))) labels.add('wording');
  return ORDER.filter((label) => labels.has(label));
}
