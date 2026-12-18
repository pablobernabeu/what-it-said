/**
 * Orders the changed sentences of a page by what hangs on them, so that the
 * ones shown first are those that somebody could act on wrongly. The weights
 * were set by reading the changes of the record beside the order they gave.
 */

import { changedFacts } from '../labels.ts';
import { opensWithInstruction } from '../passage-facts.ts';
import type { PassageFact } from '../passage-facts.ts';
import type { BlockChange, ChangeLabel, TextBlock, WordDiff } from '../types.ts';
import { similarity, tokenise } from '../words.ts';
import { sideOf } from './excerpt.ts';

/** Whether a sentence that went from one place, or came to it, has a like elsewhere in the other wording. */
export type Elsewhere = 'same' | 'alike' | undefined;

const ALIKE = 0.85;
const RELATED = 0.6;
/** 'home education' within a longer item says less than the item did. */
const WORDS_OF_A_SENTENCE = 5;

const MINOR = ['link', 'contact', 'wording'];
export const isMinor = (change: Pick<BlockChange, 'labels'>): boolean => change.labels.every((label) => MINOR.includes(label));

const words = (text: string): string[] => tokenise(text.toLowerCase()).filter((token) => /[\p{L}\p{N}]/u.test(token));

interface Sentence {
  text: string;
  words: Map<string, number>;
  size: number;
}

function bag(text: string): Sentence {
  const own = words(text);
  const counts = new Map<string, number>();
  for (const word of own) counts.set(word, (counts.get(word) ?? 0) + 1);
  return { text, words: counts, size: own.length };
}

/** Share of words in common. Figures have to agree, since another figure is another statement. */
function shared(a: Sentence, b: Sentence): number {
  let both = 0;
  for (const [word, count] of a.words) both += Math.min(count, b.words.get(word) ?? 0);
  return (2 * both) / (a.size + b.size || 1);
}

/** The sentences of a whole page, for the question whether something still stands there. */
export class PageText {
  private readonly sentences: Sentence[];
  private readonly running: string;

  constructor(blocks: TextBlock[]) {
    this.sentences = blocks.flatMap(({ text }) => text.split(/(?<=[.?!][)’'"]?)\s+(?=[\p{Lu}‘'"£(])/u)).map(bag);
    this.running = `\n${blocks.map(({ text }) => words(text).join(' ')).join('\n')}\n`;
  }

  /** Whether the words stand together somewhere on the page, as a part of any sentence. */
  holds(text: string): boolean {
    const said = words(text).join(' ');
    return said !== '' && new RegExp(`(?<=[\\n ])${said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\n ])`).test(this.running);
  }

  /** The likeness of the closest sentence. It is 1 where the same sentence stands on the page, alone or within a longer one. */
  closest(text: string): number {
    const own = bag(text);
    if (own.size === 0) return 0;
    if (own.size >= WORDS_OF_A_SENTENCE && this.holds(text)) return 1;
    return this.sentences.reduce((best, sentence) => Math.max(best, shared(own, sentence)), 0);
  }
}

const NO_YES = /^(?:no|yes)$/i;

/** 'No' that became 'Yes' in a table, or the other way round. */
const flips = (change: BlockChange): boolean => {
  const [gone, come] = (['removed', 'added'] as const).map((side) => change.diff.filter(({ op }) => op === side).map(({ text }) => text.trim()).filter(Boolean));
  return gone!.length > 0 && gone!.length === come!.length && [...gone!, ...come!].every((text) => NO_YES.test(text));
};

/** The figure in 'Youth Programme 3.2' is part of a name. */
const isName = (text: string, { start }: PassageFact): boolean => /\p{Lu}\p{L}+ $/u.test(text.slice(0, start)) && !/(?:^|[.?!] )\p{L}+ $/u.test(text.slice(0, start));

/** 'From' and 'straight away' carry the label of a date and give none. */
const FIGURE = /\d|\b(?:minute|hour|day|week|fortnight|month|year|term)s?\b/i;

const figuresIn = (text: string, facts: PassageFact[]): PassageFact[] =>
  facts.filter((fact) => (fact.label === 'amount' || fact.label === 'date') && FIGURE.test(fact.text) && (unit(fact) !== 'number' || !isName(text, fact)));

/** 'Vehicle | Rate for the 2026 to 2027 tax year | Rate before 6 April 2026' heads a table and states nothing. */
const isHeaderRow = ({ after, before }: BlockChange): boolean => {
  const { kind, text } = (after ?? before)!;
  return kind === 'table-row' && /\b(?:tax|academic) year\b/i.test(text) && !/[£%]/.test(text);
};

/** '45p' that became '55p' in the cell of a table. */
const swapsNumbers = ({ after, diff }: BlockChange): boolean =>
  after?.kind === 'table-row' && diff.some(({ op, text }, index) => op === 'removed' && diff[index + 1]?.op === 'added' && /^\W*\d/.test(text) && /^\W*\d/.test(diff[index + 1]!.text));

/** What a figure measures. '£5' cannot have become '5 days'. */
function unit({ text }: PassageFact): string {
  if (/£/.test(text)) return '£';
  if (/%/.test(text)) return '%';
  return /(minute|hour|day|week|month|year)s?\b/.exec(text)?.[1] ?? (/January|February|March|April|May|June|July|August|September|October|November|December|\b20\d\d/.test(text) ? 'date' : 'number');
}

/** 'Up to 2 weeks' in place of '1 or 2 weeks' puts no new number in the place of an old one. */
function hasNumberOfItsOwn(facts: PassageFact[], others: PassageFact[]): boolean {
  const numbers = (all: PassageFact[]): string[] => all.flatMap(({ text }) => text.match(/\d[\d,.]*/g) ?? []);
  const known = new Set(numbers(others));
  return numbers(facts).some((number) => !known.has(number));
}

const yearsIn = (text: string): number[] => (text.match(/\b20\d\d\b/g) ?? []).map(Number);

/** Most fees and rates rise by a little each April. Such a rise ranks with a new rule, and not above it. */
const SMALL_RISE = 0.1;

function risesALittle(old: PassageFact[], next: PassageFact[]): boolean {
  const amounts = [old, next].map((facts) => facts.map(({ text }) => Number(text.replace(/[^\d.]/g, '').replace(/\.$/, ''))));
  return old.every((fact) => unit(fact) === '£') && amounts[0]!.every((amount, index) => amounts[1]![index]! > amount && amounts[1]![index]! <= amount * (1 + SMALL_RISE));
}

/** A sentence that only moved on by a year or two, as many do each April. */
function rollsOver(before: string, after: string): boolean {
  const [old, next] = [yearsIn(before), yearsIn(after)];
  const masked = (text: string): string => text.replace(/\b20\d\d\b/g, '#');
  const step = next[0]! - old[0]!;
  return old.length > 0 && old.length === next.length && step >= 1 && step <= 3 && old.every((year, index) => next[index]! - year === step) && masked(before) === masked(after);
}

const FORBIDS = /\b(?:cannot|can no longer|must not|not (?:be )?(?:eligible|entitled)|no longer|will not|not be able to|no tax relief)\b/i;
const OBLIGES = /\b(?:must|have to|has to|need to|needs to|[’']ll need|will need|required to)\b/i;
const PUNISHES = /\b(?:fined?|penalt(?:y|ies)|surcharge|prosecuted|banned|imprisoned|lose|stopped|refused|rejected|evict(?:ed)?)\b/i;
const ENTITLES = /\b(?:right to|entitled to|eligible|you(?:[’']ll| will| can| may| could)? (?:get|claim)|qualify)\b/i;
/** What nobody can apply for now, and what comes to an end. */
const CLOSED = /\b(?:(?:has|have|is|are) (?:now )?(?:closed|ended|suspended)|no longer available)\b/i;
const ENDS = /\bwill (?:close|end|stop)\b/i;
const GRANTS = /\byou(?:[’']re| are| have| will be) (?:eligible|entitled|the right)\b|\byou qualify\b/i;
const TIMES = /\b(?:within|by|until|before|after|from|on or after|for|at least|up to) (?:\d|the (?:end|first)|one|two|three|four|five|six)|\b\d+ (?:working |calendar )?(?:days|weeks|months|years)\b/i;
/** 'If you cannot find it' forbids nothing. */
const CLAUSE = /\b(?:if|when|whether|in case|because|unless)\b[^,.;:]*/gi;
/** 'If you write to HMRC, include a signed declaration.' */
const OPENING_CLAUSE = /^(?:if|when|before|after|once|to)\b[^,]*, /i;
/** Help with a page or an account, and the hours of an office in a holiday, concern nobody's rights. */
const SERVICE = /\b(?:sign in|signed in|log in|online account|UKVI account|browser|webchat|helpline|opening (?:times|hours)|christmas|bank holidays?|your feedback|call charges|envelope|postage)\b/i;
/** What somebody in an example earned is nobody's limit. */
const EXAMPLE = /^(?:an )?examples?\b/i;
/** Also where no heading says that it is an example: '£3,200 - £2,172 (your income minus the threshold) = £1,028'. */
const SUPPOSES = /^for example|^this means\b.*\byou[’']d\b| = £?\d/i;
const WEIGHTY_HEADING = /eligib|who (?:can|cannot|must|is)|when you (?:can|cannot|must)|time limit|deadline|how much|how long|what you[’']ll get|\bfees?\b|\bcosts?\b|penalt|financial requirement|\brates?\b|you must/i;
const DEADLINE_HEADING = /time limit|deadline|how long you have|when to (?:apply|claim|pay)/i;

/** Words that turn a rule when one takes the place of another, although no label tells of them. */
const TURNS = ['first last', 'all any some both either one', 'full part', 'more less fewer', 'before after', 'england wales scotland ireland britain uk', 'new existing', 'employer employee', 'landlord tenant', 'single joint', 'online post phone']
  .map((family) => new Set(family.split(' ')));

function turns(diff: WordDiff[]): boolean {
  const [gone, come] = (['removed', 'added'] as const).map((side) => diff.filter(({ op }) => op === side).flatMap(({ text }) => words(text)));
  return gone!.length + come!.length <= 8 && TURNS.some((family) => gone!.some((word) => family.has(word) && !come!.includes(word)) && come!.some((word) => family.has(word) && !gone!.includes(word)));
}

export interface Ranked {
  score: number;
  elsewhere: Elsewhere;
  /** Figures that went from here and still stand elsewhere on the page, so that nobody takes a deadline for lifted. */
  stillGiven: string[];
}

/**
 * A passage that only moved weighs what its new place makes of it. An item
 * under 'You cannot claim if' that stood under 'You can claim if' now says the
 * opposite. Its labels tell, since the rules compare the headings and lead-ins.
 */
const MOVED: Partial<Record<ChangeLabel, number>> = { negation: 110, obligation: 50, condition: 40 };
const MOVED_ONLY = 5;

/** For a figure that the page gave before, or gives still, in another place, and for one that is new to it or gone from it. */
const KNOWN_FIGURE = -30;
const NEW_FIGURE = 35;

/** Negations outside an if-clause: 'you cannot', and not 'if you cannot'. */
function denialsIn(text: string, facts: PassageFact[]): number {
  const clauses = [...text.matchAll(CLAUSE)].map((match) => [match.index, match.index + match[0].length] as const);
  return facts.filter(({ label, value, start }) => (label === 'negation' || value === 'cannot') && !clauses.some(([from, to]) => start >= from && start < to)).length;
}

export interface Surroundings {
  /** The page as a whole on the side on which a sentence is missing. */
  other?: PageText | undefined;
  /** Title of the page. A sentence about its subject matters more than one about accounts and forms. */
  title: string;
  /** The same words were added to several pages, as a notice about appointments may be. */
  isWidespread: (text: string) => boolean;
}

/** 'rent' for 'renting' and 'rental'. Short words say nothing about a subject. */
const stems = (text: string): string[] => words(text).filter((word) => word.length >= 4 && !/^(?:your|with|from|what|that|when|have|work|apply|claim|england|guidance)$/.test(word)).map((word) => word.slice(0, 4));

export function rank(change: BlockChange, { other, title, isWidespread }: Surroundings): Ranked {
  const { op, diff } = change;
  const { removed, added } = changedFacts(change);
  const [before, after] = [sideOf(diff, 'removed').trim(), sideOf(diff, 'added').trim()];
  const [old, next] = [figuresIn(before, removed), figuresIn(after, added)];
  const unpaired = op === 'changed' && old.length === next.length ? [] : op === 'removed' ? old : op === 'added' ? next : old.length > next.length ? old : next;
  const known = unpaired.filter(({ text }) => other?.holds(text));
  let score = 0;
  let elsewhere: Elsewhere;

  if (op === 'moved') {
    score = Math.max(MOVED_ONLY, ...change.labels.map((label) => MOVED[label] ?? 0));
  } else if (op === 'changed') {
    const likeness = similarity(before, after);
    const inPlace = old.length > 0 && old.length === next.length && likeness >= RELATED && old.every((fact, index) => unit(fact) === unit(next[index]!)) && hasNumberOfItsOwn(old, next) && hasNumberOfItsOwn(next, old);
    if (flips(change)) score += 140;
    else if (inPlace) score += rollsOver(before, after) ? 30 : risesALittle(old, next) ? 122 : 140;
    else if (swapsNumbers(change)) score += 90;
    else if (old.length + next.length > 0) score += 45;
    const denials = [[before, removed], [after, added]].map(([text, facts]) => denialsIn(text as string, facts as PassageFact[]));
    if (denials[0] !== denials[1]) score += likeness >= 0.7 ? 90 : 40;
    if (likeness >= 0.7 && turns(diff)) score += 60;
    const modals = [removed, added].map((facts) => facts.filter(({ label }) => label === 'obligation').map(({ value }) => value).join());
    if (modals[0] !== modals[1]) score += /must|should|cannot|instruction/.test(modals.join()) ? 25 : 10;
    if ([...removed, ...added].some(({ label }) => label === 'condition')) score += 20;
  } else {
    const text = op === 'removed' ? before : after;
    const statement = text.replace(CLAUSE, '');
    if (FORBIDS.test(statement)) score += 60;
    else if (/\b(?:unless|only if)\b/i.test(text)) score += 25;
    if (PUNISHES.test(statement) || OBLIGES.test(statement)) score += 45;
    else if (opensWithInstruction(text.replace(OPENING_CLAUSE, ''))) score += (change.after ?? change.before)!.kind === 'list-item' ? 15 : 35;
    if (/\bshare (?:this |your )?information\b/i.test(text)) score += 50;
    if (/£\d/.test(text)) score += 45;
    else if (/\d%/.test(text)) score += 30;
    if (TIMES.test(text)) score += change.context.some((heading) => DEADLINE_HEADING.test(heading)) ? 50 : 30;
    if (CLOSED.test(statement)) score += 100;
    else if (ENDS.test(statement)) score += 45;
    if (GRANTS.test(statement)) score += 45;
    else if (ENTITLES.test(text)) score += 20;
    if (change.labels.includes('condition')) score += 15;
    score = Math.min(score, 110);
    const closest = other?.closest(text) ?? 0;
    if (closest >= ALIKE) score -= 70;
    else if (closest >= RELATED) score -= 25;
    elsewhere = closest === 1 ? 'same' : closest >= ALIKE ? 'alike' : undefined;
    if (words(text).length <= 4) score -= 15;
    if (isHeaderRow(change) || ['part', 'heading'].includes((change.after ?? change.before)!.kind)) score -= 60;
    // A table that was rebuilt sheds and gains many rows with the same figures.
    else if ((change.after ?? change.before)!.kind === 'table-row') score -= 15;
    if (op === 'added' && isWidespread(text)) score -= 30;
  }
  if (unpaired.length > 0 && other) score += known.length === unpaired.length ? KNOWN_FIGURE : NEW_FIGURE;
  const full = op === 'removed' ? before : after;
  const isSubject = stems(title).some((stem) => stems(full).includes(stem));
  if (isSubject) score += 10;
  // 'They must register and send copies of the following:' says something by itself. 'You can:' does not.
  if (/:$/.test(full)) score -= words(full).length > 12 ? 5 : 25;
  if (!SERVICE.test(title) && [full, ...change.context].some((text) => SERVICE.test(text))) score -= 30;
  if (change.context.some((heading) => EXAMPLE.test(heading)) || SUPPOSES.test(full)) score -= 130;
  if (change.context.some((heading) => WEIGHTY_HEADING.test(heading))) score += 10;
  if (isMinor(change) && score < 60) score = Math.min(score, 0) - 10;
  const stillGiven = op === 'added' || elsewhere ? [] : known.filter(({ text }) => old.some((fact) => fact.text === text) && /[£%]|\p{L}/u.test(text)).map(({ text }) => text);
  return { score, elsewhere, stillGiven: [...new Set(stillGiven)].slice(0, 2) };
}
