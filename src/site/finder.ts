/**
 * What the record can say about the wording of a day. Used by the date finder
 * in the browser.
 *
 * The record knows moments and not days: a check at half past five in the
 * morning says nothing about the afternoon. Most pages are edited in office
 * hours, so the day on which a page changes is mostly the day before the new
 * wording is found.
 */

import { day } from './dates.ts';

/** One stored version with the first and the last moment at which its text was read. */
export interface Span {
  seen: string;
  confirmed: string;
  /** Read by the daily check, as opposed to copies from an archive. */
  daily: boolean;
  /** Identifies the text. Versions with the same text can come from several sources. */
  text: string;
}

/** A moment at which the page was read, and the place of the version among the spans. */
export interface Sighting {
  at: string;
  span: number;
}

export type Answer =
  /** The record begins later. */
  | { kind: 'before-record'; first: Sighting }
  /** The last reading was earlier. */
  | { kind: 'after-record'; last: Sighting }
  /**
   * Read on that very day, once or more. `earlier` is the last reading before
   * that day and `later` the first one after it, each only where it brought
   * another text. `unread` is true when the page has not been read since.
   */
  | { kind: 'read'; sightings: Sighting[]; earlier?: Sighting; later?: Sighting; unread: boolean }
  /** The daily checks found the same text before that day, on it and after it. */
  | { kind: 'settled'; span: number }
  /** The same text was read before and after that day, but not on it. */
  | { kind: 'between'; span: number; from: Sighting; until: Sighting }
  /** One text was read before that day and another one after it. */
  | { kind: 'gap'; before: Sighting; after: Sighting };

/**
 * `spans` runs from the oldest version to the newest. `missed` lists the days
 * within the daily checks on which the page was not read.
 */
export function findWording(spans: Span[], date: string, missed: string[] = []): Answer {
  const sightings = spans
    .flatMap(({ seen, confirmed }, span): Sighting[] => (seen === confirmed ? [{ at: seen, span }] : [{ at: seen, span }, { at: confirmed, span }]))
    .sort((a, b) => a.at.localeCompare(b.at));
  const textOf = ({ span }: Sighting): string => spans[span]!.text;
  const before = sightings.findLast(({ at }) => day(at) < date);
  const after = sightings.find(({ at }) => day(at) > date);
  const own = sightings.filter(({ at }) => day(at) === date);

  if (own.length > 0) {
    // Two readings of one text on one day say no more than the last of them.
    const distinct = own.filter((sighting, index) => own[index + 1] === undefined || textOf(own[index + 1]!) !== textOf(sighting));
    return {
      kind: 'read',
      sightings: distinct,
      ...(before && textOf(before) !== textOf(own[0]!) ? { earlier: before } : {}),
      ...(after && textOf(after) !== textOf(own.at(-1)!) ? { later: after } : {}),
      unread: after === undefined,
    };
  }
  if (!before) return { kind: 'before-record', first: sightings[0]! };
  if (!after) return { kind: 'after-record', last: before };
  if (textOf(before) !== textOf(after)) return { kind: 'gap', before, after };
  if (before.span === after.span && spans[before.span]!.daily && !missed.includes(date)) return { kind: 'settled', span: before.span };
  return { kind: 'between', span: before.span, from: before, until: after };
}
