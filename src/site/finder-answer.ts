/** The answer of the date finder in words. It never claims more hours of a day than the record has seen. */

import { atOn, clock, longDate, withoutSharedYear } from './dates.ts';
import { findWording } from './finder.ts';
import type { Sighting, Span } from './finder.ts';

/** A piece of the answer: plain words, a link to a wording, or a link to one of the two official places. */
export type Piece = string | { text: string; span: number } | { text: string; place: 'archive' | 'live' };

const OFFICIAL: Piece[] = [{ text: 'The UK Government Web Archive', place: 'archive' }, ' may hold a copy from that time.'];

export function answerFor(spans: Span[], date: string, missed: string[] = []): Piece[] {
  const when = longDate(`${date}T12:00:00Z`);
  const found = findWording(spans, date, missed);
  const wording = ({ span }: Sighting, text: string): Piece => ({ text, span });

  switch (found.kind) {
    case 'before-record':
      return [`The record of this page begins ${atOn(found.first.at)}, so it cannot say what stood there on ${when}. `, ...OFFICIAL];

    case 'after-record':
      return [`This page was last read ${atOn(found.last.at)}. `, wording(found.last, 'The wording at that time'), ' is the latest on record. ', { text: 'The live page', place: 'live' }, ' shows what it says now.'];

    case 'settled':
      return [{ text: `What it said on ${when}`, span: found.span }, '. The check of that day found this wording, and so did the checks before and after it.'];

    case 'read': {
      const { sightings, earlier, later, unread } = found;
      const [first, last] = [sightings[0]!, sightings.at(-1)!];
      const short = withoutSharedYear(`${date}T12:00:00Z`, (later ?? last).at);
      const answer: Piece[] = sightings.length === 1 ? [] : [`The page changed on ${when}. `];
      sightings.forEach((sighting, index) => {
        answer.push(wording(sighting, `${index === 0 ? 'At' : 'at'} ${clock(sighting.at)} on ${when} it said this`), index === sightings.length - 1 ? '. ' : ', and ');
      });
      if (earlier) answer.push(wording(earlier, 'Another wording'), ` was last seen ${atOn(earlier.at)}, so the page may have said that until shortly before ${clock(first.at)}. `);
      if (later) answer.push(wording(later, 'Another wording'), ` was found ${atOn(later.at)}, so the page may have changed later on ${short}.`);
      else if (unread) answer.push('It has not been read since, so the page may have changed later that day.');
      else answer.push('The next reading found the same wording.');
      return answer;
    }

    case 'between':
      return [
        `There is no copy from ${when}. `, { text: 'The same wording', span: found.span },
        ` was read before that day, on ${longDate(found.from.at)}, and after it, on ${longDate(found.until.at)}. It probably stood there on ${when}, unless it was changed and changed back in between.`,
      ];

    case 'gap':
      return [
        `${when} falls in a gap. One wording was last seen `, wording(found.before, atOn(found.before.at)), ' and another was first seen ', wording(found.after, atOn(found.after.at)),
        '. The page changed at some time between the two, so the record cannot say which wording stood there on the day you chose, or whether it was a third one. ', ...OFFICIAL,
      ];
  }
}
