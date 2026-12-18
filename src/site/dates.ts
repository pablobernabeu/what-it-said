/**
 * Dates as the site writes them. The record keeps UTC. GOV.UK shows London
 * time, and an update published at midnight in summer would otherwise appear
 * under the day before.
 */

const LONDON = 'Europe/London';

const longForm = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: LONDON });
const clockForm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: LONDON });
const isoForm = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: LONDON });

/** '16 December 2026' */
export const longDate = (moment: string): string => longForm.format(new Date(moment));

/** '16:49' */
export const clock = (moment: string): string => clockForm.format(new Date(moment));

/** 'at 05:30 on 16 March 2026' */
export const atOn = (moment: string): string => `at ${clock(moment)} on ${longDate(moment)}`;

/** '2026-12-16', the London day, as used in addresses. */
export const day = (moment: string): string => isoForm.format(new Date(moment));

/** Whole days from one moment to another, by the calendar. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(day(to)) - Date.parse(day(from))) / 86_400_000);
}

/** The first of two dates, without the year when the second shares it: '7 June'. */
export function withoutSharedYear(from: string, to: string): string {
  const [first, year] = [longDate(from), longDate(to).slice(-4)];
  return first.endsWith(year) ? first.slice(0, -5) : first;
}

/** '7 June and 13 July 2026' */
export const datePair = (from: string, to: string): string => `${withoutSharedYear(from, to)} and ${longDate(to)}`;

const monthForm = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: LONDON });

/** 'Oct 2025 to Nov 2026', or 'Nov 2026' within one month. */
export function months(from: string, to: string): string {
  const [first, last] = [from, to].map((moment) => monthForm.format(new Date(moment)).replace('Sept', 'Sep'));
  return first === last ? last! : `${first} to ${last}`;
}

/** Monday of the ISO week that holds a day, as '2026-12-14'. */
export function weekStart(moment: string): string {
  const date = new Date(`${day(moment)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function addDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
