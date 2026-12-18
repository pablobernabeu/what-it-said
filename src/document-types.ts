/**
 * What readers of each kind of GOV.UK page can see of its dates. GOV.UK keeps
 * the date of the last major update for every page and shows it on a few kinds
 * only, so the record must not speak of 'the date on the page' for the others.
 * Read from live pages on 16 December 2026.
 */

type DateShown =
  /** The page shows the date of its last major update. */
  | 'shown'
  /** The page shows no date. */
  | 'not-shown'
  /** The page shows a date of another kind, which this record does not hold. */
  | 'another-date';

const SHOWN = new Set(['detailed_guide', 'policy_paper', 'guidance', 'html_publication']);
const ANOTHER = new Set(['manual_section', 'calendar']);

export function dateShown(documentType: string): DateShown {
  if (SHOWN.has(documentType)) return 'shown';
  return ANOTHER.has(documentType) ? 'another-date' : 'not-shown';
}
