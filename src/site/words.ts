/** Wording that several pages share. */

import type { ChangeLabel, Source } from '../types.ts';

export const LABEL_NAMES: Record<ChangeLabel, string> = {
  amount: 'Amount',
  date: 'Date or period',
  obligation: 'Duty or option',
  condition: 'Condition',
  negation: 'Negation',
  contact: 'Contact details',
  link: 'Link',
  wording: 'Wording',
};

export const LABEL_MEANINGS: Record<ChangeLabel, string> = {
  amount: 'Sums of money, percentages, ages, hours of work and other quantities with their limits.',
  date: 'Dates, times, tax years, deadlines and periods such as ‘within 28 days’.',
  obligation: 'Must, should, may, can, will, have to and need to, and instructions such as ‘Send the form’.',
  condition: 'If, unless, only, at least, up to, before, after and eligible, and items in a list of conditions.',
  negation: 'Not, cannot, no, never, without and the like.',
  contact: 'Telephone numbers, email and postal addresses and opening hours.',
  link: 'A link was added or removed, or leads to another address.',
  wording: 'Any other change of words.',
};

export const SOURCE_NAMES: Record<Source, string> = {
  'govuk-content-api': 'GOV.UK',
  'common-crawl': 'Common Crawl',
};

export const ATTRIBUTION = 'Contains public sector information licensed under the Open Government Licence v3.0.';
export const OWN_LAYER = 'Dates, labels and summaries by Pablo Bernabeu, under the Creative Commons Attribution 4.0 licence.';

/** '1 page', '3 pages', '1,200 pages' */
export const count = (number: number, one: string, many = `${one}s`): string =>
  `${number.toLocaleString('en-GB')} ${number === 1 ? one : many}`;

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Small numbers in words, as running text has them. */
export const countInWords = (number: number, one: string, many = `${one}s`): string =>
  `${SMALL[number] ?? number.toLocaleString('en-GB')} ${number === 1 ? one : many}`;

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** 'a, b and c' */
export const list = (items: string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** Words in quotation marks. A link text that is itself a quotation, as '‘Application form’' is, keeps its own marks and gets no second pair. */
export const quote = (text: string): string => (/^‘[^‘’]*’$/.test(text) ? text : `‘${text}’`);

/** At most `length` characters, cut at a word so that a quotation stays readable. */
export function shorten(text: string, length: number): string {
  if (text.length <= length) return text;
  return `${text.slice(0, length).replace(/[\s,.;:]*\s\S*$/, '')}…`;
}
