/**
 * Reads the facts of one passage that a label can rest on.
 *
 * The figures, dates, negations, obligation words and conditions come from the
 * StillSays engine. This module adds what matters in guidance and what the
 * engine leaves to its caller: the unit of a figure ('28 days' is a period and
 * '28 hours a week' is an amount), deadlines, opening hours, postal addresses,
 * and instructions such as 'Send the form'.
 */

import { extractFacts } from '../vendor/stillsays-engine/engine.js';
import type { Fact } from '../vendor/stillsays-engine/types.ts';
import type { ChangeLabel } from './types.ts';

type FactLabel = Exclude<ChangeLabel, 'wording' | 'link'>;

export interface PassageFact {
  label: FactLabel;
  /** Comparable form. Two ways of writing the same fact share it. */
  value: string;
  /** As written on the page. */
  text: string;
  start: number;
  end: number;
}

const SMALL_NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NUMBER = String.raw`(?:\d+(?:\.\d+)?|${SMALL_NUMBERS.slice(1).join('|')})`;
const UNIT = '(?:minute|hour|day|week|fortnight|month|year)';
const WEEKDAY = '(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?';

const PERIOD = new RegExp(
  String.raw`\b(${NUMBER}|(?<=\b(?:within|for|after|before|every|in|about|least|to|than|last|under|over) )an?)` +
    String.raw`(?:(?: ?[-–] ?| to | or | and )(${NUMBER}))?` +
    String.raw`[ -](?:(working|business|calendar|clear|full|whole|consecutive|complete|tax|academic|school) )?(${UNIT})s?\b(?!-old| old| of age)`,
  'giu',
);
const RATE = /^['’]? ?(?:of work )?(?:a|an|per|each|every|in a) (day|week|fortnight|month|year|term)\b/iu;
const REGULAR = /\b(daily|weekly|fortnightly|monthly|quarterly|yearly|annual|annually|termly)\b/giu;
const AT_ONCE = /\b(?:immediately|straight ?away|as soon as(?: possible| you can)?|right away)\b/giu;
const DEADLINE = /\b(within|until|till|by|no later than|not later than|on or before|on or after|before|after|from|since)$/iu;

const numberOf = (text: string): number => {
  const word = SMALL_NUMBERS.indexOf(text.toLowerCase());
  if (word >= 0) return word;
  return /^an?$/i.test(text) ? 1 : Number(text);
};

/** Length in the smallest unit of its family, so that '2 weeks' equals '14 days' and '1 year' equals '12 months'. */
function periodValue(count: number, unit: string, quality: string | undefined): string {
  if (/working|business/i.test(quality ?? '')) return `${count} working days`;
  if (/tax|academic|school/i.test(quality ?? '')) return `${count} ${quality!.toLowerCase()} ${unit}`;
  switch (unit.toLowerCase()) {
    case 'minute': return `${count} min`;
    case 'hour': return `${count * 60} min`;
    case 'day': return `${count * 1440} min`;
    case 'week': return `${count * 7 * 1440} min`;
    case 'fortnight': return `${count * 14 * 1440} min`;
    case 'month': return `${count} months`;
    default: return `${count * 12} months`;
  }
}

/** Passages that only say how to get in touch. Their figures and conditions say nothing about the rules. */
const CONTACT_LINE = new RegExp(
  String.raw`^(?:(?:telephone|textphone|phone|minicom|fax|e-?mail|welsh(?: language| speakers)?|(?:calling )?(?:from )?outside (?:the )?uk)\b[^.:]{0,40}:` +
    String.raw`|(?:text relay|relay uk|british sign language|video relay|find out about call charges)\b)` +
    String.raw`|^(?:open |closed |lines are open )?${WEEKDAY}(?: \d{1,2} \p{L}+(?: \d{4})?)?(?: (?:to|and) ${WEEKDAY})?(?:,| \||:| from| \d|$)`,
  'iu',
);
const OPENING_HOURS = new RegExp(
  String.raw`(?:${WEEKDAY} (?:to|and) ${WEEKDAY})[^.;]*|\b(?:open|closed)\b[^.;|]*?\d(?:am|pm)[^.;|]*|\b24 hours a day\b(?:,? (?:and )?(?:7|seven) days a week)?`,
  'giu',
);
const OPENING_CONTEXT = /\bopening (?:times|hours)\b/i;
const POSTCODE = /\b(?:[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}|BFPO \d+|PO Box \d+)\b/gu;
const SHORT_PHONE = /\b(?:call|dial|phone|ring|text)(?: \p{Lu}+ to)? (\d{3,6})\b(?! (?:people|times|days|hours))/giu;

/** Names and references hold figures that measure nothing. */
const REFERENCE = new RegExp(
  [
    String.raw`\b(?:step|part|section|page|paragraph|chapter|figure|table|box|question|article|schedule|regulation|rule|annex|appendix|class|tier|level|entry|form|volume|stage|route|band|group|category|grade) \d+(?:\.\d+)*[A-Z]?\b(?! years)`,
    String.raw`\b(?:Act|Order|Regulations|Rules|Scheme|Directive)(?: \([^)]*\))? (?:19|20)\d{2}\b`,
    String.raw`\bCOVID-19\b`,
    String.raw`\b18001\b`,
    // The size of a file to download.
    String.raw`\b\d+(?:\.\d+)? ?[KM]B\b`,
  ].join('|'),
  'giu',
);

/**
 * 'Check if you can apply' names a question that another page answers. The
 * words inside it lay down nothing. 'You get advice if you ask' is no question.
 */
const ASKING = String.raw`check|checking|find out|finding out|see|read|learn|ask|know|decide|decides|work out|understand`;
const QUESTION = new RegExp(
  String.raw`\b(?:(?:${ASKING}) (?:\p{L}+ ){0,2}?(?:if|whether|how|what|when|where|who|which|about|on)` +
    String.raw`|(?:information|guidance|advice|more) (?:\p{L}+ ){0,2}?(?:whether|how|what|when|where|who|which|about|on))\b[^.;:|]*`,
  'giu',
);

const SIGNPOST = /^(?:you can (?:also )?|there(?:’|'| i)s )?(?:find out|read|see|check|view|download|use this|this (?:guide|page|information)|for (?:more|further)|more (?:information|about)|get (?:more )?(?:help|advice|information|support))\b/iu;

/**
 * Verbs that open an instruction. Those that only lead to another page are left
 * out. The word after the verb tells 'email the council' from 'email address'.
 */
const INSTRUCTION =
  /^(?:(?:then|also|please|next|and|or),? )*(?:do not |don['’]t )?(?:accept|add|agree|allow|answer|appeal|apply|appoint|arrange|ask|attach|attend|book|bring|calculate|call|cancel|choose|claim|collect|complete|confirm|contact|correct|deduct|deliver|email|enclose|enter|fill in|file|follow|give|hand|include|inform|insure|keep|leave|list|make|notify|obtain|pay|phone|post|prepare|print|produce|prove|provide|put|record|register|renew|repay|reply|report|request|respond|return|say|scan|select|send|serve|set up|show|sign|state|stop|submit|supply|take|tell|translate|update|upload|withdraw|work|write)(?= )/iu;
/** A name after the verb counts too, which is why this one minds its capitals. */
const OBJECT =
  /^ (?:(?:the|your|a|an|any|all|both|each|every|one|this|these|it|them|us|their|his|her|for|to|in|on|by|at|with|from|as|up|out|if|online|again|back|details|proof|evidence|copies|documents|information|photos|photographs|records|changes|rent|tax|time|sure|some|part|or|and|within|into)\b|\p{Lu}|\d|[‘'“])/u;
/** 'You'll need your bank details' obliges as much as 'you must give them'. */
const NEED = /\b(?:you|they|he|she|tenants?|employers?|employees?|landlords?|applicants?|parents?|child|children|partner|person)(?: may| might|['’]ll| will| do(?:es)? not| don['’]t)? (?:also |usually |normally |only |still )?needs? (?!to\b)/giu;

const COMPARATORS: [value: string, pattern: RegExp][] = [
  ['at least', /\bor (?:more|over|above|older|later|longer)\b|\band (?:over|above)\b|\bminimum\b/giu],
  ['more than', /\b(?:more|greater|longer|older|higher|later) than\b(?= ?(?:£|\d|an? |one|two|three))|\b(?:over|above|exceeds?|exceeding)(?= (?:£|\d|the age of))/giu],
  ['up to', /\bor (?:less|fewer|under|below|younger|earlier)\b|\band under\b|\bmaximum\b/giu],
  ['less than', /\b(?:less|fewer|lower|younger|shorter|earlier) than\b(?= ?(?:£|\d|an? |one|two|three))|\b(?:under|below)(?= (?:£|\d|the age of))/giu],
  ['eligible', /\b(?:in)?eligible\b|\bqualif(?:y|ies|ied|ying)\b/giu],
];

/**
 * What somebody stands to gain or to lose. 'Your right to work' and 'the Right
 * to Buy scheme' are names of things to prove or to apply for, and no grant.
 */
const STAKES: [value: string, pattern: RegExp][] = [
  ['right', /\b(?:the|a|an?y|no|legal|statutory) rights? to\b|\b(?:have|has|had|get|gets|keep|keeps) rights\b/giu],
  ['entitled', /\bentitle(?:d|s|ment|ments)\b/giu],
  [
    'penalty',
    /\b(?:a|the|an?y|this|that|unlimited|of|or|and|to|£[\d,]+) fines?\b|\bfined\b|\bpenalt(?:y|ies)\b|\bprosecut(?:ed|ion)\b|\bcriminal offence\b|\bsent to prison\b|\bsanction(?:ed|s)?\b|\b(?:named|name published) (?:online|publicly)\b/giu,
  ],
  [
    'lose',
    /\blos(?:e|es|ing) (?:\p{L}+ ){0,2}?(?:rights?|entitlements?|benefits?|payments?|money|deposit|home|place|support|protection|status|citizenship|nationality|visa|licence)\b/giu,
  ],
];
/** 'You may have to pay' is a softer duty than 'you have to pay'. */
const PERHAPS = /\b(?:may|might|could)(?: also| still| then| sometimes)? $/iu;
/**
 * 'You will not have to pay' frees from a duty. Since its version 0.2.0 the
 * engine gives the 'not' to 'will' and reads 'have to' after it as 'must'.
 */
const RELEASED = /(?:\bnot|\bnever|n['’]t) $/iu;
/**
 * 'A permitted paid engagement' and 'Permitted work' are names of things.
 * Since its version 0.2.0 the engine reads 'permitted' and 'allowed' alone as
 * 'can', which is right for 'work is permitted' and not for these.
 */
const isNamed = (text: string, start: number, end: number): boolean =>
  /^(?:permitted|allowed)$/i.test(text.slice(start, end)) &&
  /(?:^|\b(?:a|an|the|any|other|no|your|their|for|of|do|doing) )[‘'“]?$/iu.test(text.slice(0, start)) &&
  /^ (?!(?:to|by|in|if|for|under|only|and|or|as|when|where|unless|except|provided|providing|subject|on|at|with|from|during|while)\b)\p{L}/iu.test(text.slice(end));
/** 'Courses provided by a sponsor' sets no condition, unlike 'provided you tell us'. */
const isSupplied = (text: string, start: number, end: number): boolean =>
  /^provided$/i.test(text.slice(start, end)) && !/^ (?:that|you|they|we|the|your|it|he|she|there|this|these|no|all)\b/i.test(text.slice(end));
const ENGINE_CONDITIONS: Record<string, string> = { 'at most': 'up to', 'as long as': 'if', provided: 'if' };
/** Words for time that count as conditions only beside a date or a period, or in a new sentence. */
export const TIME_WORDS = new Set(['before', 'after']);

/** Positions that an earlier and more specific reading has used up. */
class Claims {
  readonly #taken: Uint8Array;

  constructor(length: number) {
    this.#taken = new Uint8Array(length);
  }

  take(start: number, end: number): void {
    this.#taken.fill(1, start, end);
  }

  free(start: number, end: number): boolean {
    return !this.#taken.subarray(start, end).includes(1);
  }
}

export function isContactLine(text: string, context: readonly string[] = []): boolean {
  return CONTACT_LINE.test(text) || (/\d(?:am|pm)\b|\bclosed\b/i.test(text) && context.some((title) => OPENING_CONTEXT.test(title)));
}

export const isSignpost = (sentence: string): boolean => SIGNPOST.test(sentence);

export function opensWithInstruction(sentence: string): boolean {
  const verb = INSTRUCTION.exec(sentence)?.[0];
  return verb !== undefined && OBJECT.test(sentence.slice(verb.length)) && !isSignpost(sentence);
}

export function readPassage(text: string, context: readonly string[] = []): PassageFact[] {
  const found: PassageFact[] = [];
  const claims = new Claims(text.length);
  const add = (label: FactLabel, value: string, start: number, end: number): void => {
    found.push({ label, value, text: text.slice(start, end), start, end });
  };

  if (isContactLine(text, context)) {
    add('contact', text.toLowerCase(), 0, text.length);
    return found;
  }

  const facts = extractFacts(text, 'en');
  readContacts(text, facts, claims, add);
  for (const match of text.matchAll(REFERENCE)) claims.take(match.index, match.index + match[0].length);
  readPeriods(text, claims, add);
  readFigures(text, facts, claims, add);
  readConditions(text, facts, claims, add);
  return found.sort((a, b) => a.start - b.start || a.end - b.end);
}

type Add = (label: FactLabel, value: string, start: number, end: number) => void;

function readContacts(text: string, facts: Fact[], claims: Claims, add: Add): void {
  const claim = (value: string, start: number, end: number): void => {
    if (!claims.free(start, end)) return;
    claims.take(start, end);
    add('contact', value.toLowerCase(), start, end);
  };
  for (const fact of facts) if (fact.kind === 'phone' || fact.kind === 'email') claim(fact.value, fact.start, fact.end);
  for (const pattern of [POSTCODE, OPENING_HOURS]) {
    for (const match of text.matchAll(pattern)) claim(match[0], match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(SHORT_PHONE)) {
    const end = match.index + match[0].length;
    claim(match[1]!, end - match[1]!.length, end);
  }
}

/** The word of a deadline just before a date or a period: 'within', 'by', 'before'. */
function readDeadline(text: string, start: number, add: Add): void {
  const lead = text.slice(Math.max(0, start - 24), start);
  const word = DEADLINE.exec(lead.replace(/ (?:the (?:end of )?)?$/, ''));
  if (!word) return;
  const at = Math.max(0, start - 24) + word.index;
  const said = word[1]!.toLowerCase();
  const value = { till: 'until', 'not later than': 'by', 'no later than': 'by', 'on or before': 'by', since: 'from', 'on or after': 'from' }[said] ?? said;
  if (value === 'before' || value === 'after') add('condition', `${value} date`, at, at + said.length);
  else add('date', value, at, at + said.length);
}

function readPeriods(text: string, claims: Claims, add: Add): void {
  for (const match of text.matchAll(PERIOD)) {
    const [whole, first, second, quality, unit] = match;
    const start = match.index;
    const end = start + whole.length;
    if (!claims.free(start, end)) continue;
    claims.take(start, end);
    const rate = RATE.exec(text.slice(end));
    if (rate) claims.take(end, end + rate[0].length);
    const label = rate && /hour/i.test(unit!) ? 'amount' : 'date';
    const counts = [first!, ...(second === undefined ? [] : [second])].map(numberOf);
    const value = counts.map((count) => periodValue(count, unit!, quality)).join('-') + (rate ? `/${rate[1]!.toLowerCase()}` : '');
    add(label, value, start, rate ? end + rate[0].length : end);
    if (label === 'date') readDeadline(text, start, add);
  }
  for (const match of text.matchAll(AT_ONCE)) {
    if (claims.free(match.index, match.index + match[0].length)) add('date', 'at once', match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(REGULAR)) {
    const word = match[1]!.toLowerCase().replace('annually', 'yearly').replace('annual', 'yearly');
    add('date', `every ${word}`, match.index, match.index + match[0].length);
  }
}

function readFigures(text: string, facts: Fact[], claims: Claims, add: Add): void {
  for (const fact of facts) {
    const { kind, start, end, value } = fact;
    if (kind === 'negation' || kind === 'obligation' || kind === 'condition' || kind === 'link') continue;
    if (!claims.free(start, end)) continue;
    if (kind === 'money') {
      const rate = RATE.exec(text.slice(end)) ?? / (daily|weekly|monthly|yearly|annual)$/i.exec(text.slice(0, start));
      add('amount', rate ? `£${value}/${rate[1]!.toLowerCase()}` : `£${value}`, start, end);
    } else if (kind === 'percentage') {
      add('amount', value, start, end);
    } else if (kind === 'date' || kind === 'time') {
      add('date', value, start, end);
      readDeadline(text, start, add);
    } else if (/^(?:19|20)\d{2}s?$/.test(value) && /^\d{4}/.test(fact.text)) {
      add('date', value, start, end);
      readDeadline(text, start, add);
    } else if (/^\d/.test(value) && value !== '1') {
      // Codes such as 'P45' name a form. 'One' and '1' are mostly pronouns.
      add('amount', value, start, end);
    }
  }
}

/** 'Cannot', 'can't' and 'not able to' forbid, where 'can' allows. */
const isDenied = (text: string, start: number, end: number): boolean =>
  /not|n['’]t/i.test(text.slice(start, end)) || /^ not\b/i.test(text.slice(end)) || /\bnot $/i.test(text.slice(0, start));

function readConditions(text: string, facts: Fact[], claims: Claims, add: Add): void {
  const questions = [...text.matchAll(QUESTION)].map((match) => [match.index, match.index + match[0].length] as const);
  const asked = (start: number): boolean => questions.some(([from, to]) => start >= from && start < to);

  for (const { kind, start, end, value } of facts) {
    if ((kind !== 'negation' && kind !== 'obligation' && kind !== 'condition') || asked(start) || !claims.free(start, end)) continue;
    if (kind === 'negation') add('negation', 'not', start, end);
    // The engine counts 'entitled' among the words for 'can'. Here it is a fact of its own.
    else if (kind === 'obligation' && /entitle/i.test(text.slice(start, end))) continue;
    else if (kind === 'obligation' && isNamed(text, start, end)) continue;
    else if (kind === 'obligation' && value === 'must' && PERHAPS.test(text.slice(0, start))) add('obligation', 'may have to', start, end);
    else if (kind === 'obligation' && value === 'must' && RELEASED.test(text.slice(0, start)) && !/not|n['’]t/i.test(text.slice(start, end))) add('obligation', 'need not', start, end);
    else if (kind === 'obligation') add('obligation', value === 'can' && isDenied(text, start, end) ? 'cannot' : value, start, end);
    else if (isSupplied(text, start, end)) continue;
    else if (TIME_WORDS.has(value) && !/^ (?!but\b|and\b|or\b)[\p{L}\d]/u.test(text.slice(end))) continue;
    else if (!['within', 'until', 'no later than'].includes(value)) add('condition', ENGINE_CONDITIONS[value] ?? value, start, end);
  }
  for (const match of text.matchAll(NEED)) {
    const denied = /not|n['’]t/.test(match[0]);
    if (!asked(match.index)) add('obligation', denied ? 'need not' : 'must', match.index, match.index + match[0].trimEnd().length);
  }
  for (const [value, pattern] of STAKES) {
    for (const match of text.matchAll(pattern)) {
      if (!asked(match.index)) add('obligation', value, match.index, match.index + match[0].length);
    }
  }
  for (const [value, pattern] of COMPARATORS) {
    for (const match of text.matchAll(pattern)) {
      // The engine already reads 'a minimum of'.
      const known = facts.some((fact) => fact.kind === 'condition' && fact.start < match.index + match[0].length && fact.end > match.index);
      if (!asked(match.index) && !known) add('condition', value, match.index, match.index + match[0].length);
    }
  }
}
