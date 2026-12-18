/** Checks run at 05:30 in the morning here, so most edits fall after the check of their day. */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerFor } from '../../src/site/finder-answer.ts';
import type { Piece } from '../../src/site/finder-answer.ts';
import { findWording } from '../../src/site/finder.ts';
import type { Span } from '../../src/site/finder.ts';

const copy = (at: string, text: string, confirmed = at): Span => ({ seen: at, confirmed, daily: false, text });
const daily = (seen: string, confirmed: string, text: string): Span => ({ seen: `${seen}T05:30:00Z`, confirmed: `${confirmed}T05:30:00Z`, daily: true, text });

const spans: Span[] = [
  copy('2026-01-10T19:15:00Z', 'a'),
  copy('2026-02-01T12:00:00Z', 'b', '2026-02-20T12:00:00Z'),
  daily('2026-03-10', '2026-03-16', 'c'),
  daily('2026-03-17', '2026-03-24', 'd'),
];
const ask = (date: string, missed: string[] = []) => findWording(spans, date, missed);
const say = (date: string, all = spans): string => answerFor(all, date).map((piece: Piece) => (typeof piece === 'string' ? piece : `[${piece.text}]`)).join('');
const linked = (date: string, all = spans): number[] => answerFor(all, date).flatMap((piece) => (typeof piece === 'object' && 'span' in piece ? [piece.span] : []));

test('on the last day before a new wording is found, the finder says that the page may have changed after the check', () => {
  assert.deepEqual(ask('2026-03-16'), {
    kind: 'read', sightings: [{ at: '2026-03-16T05:30:00Z', span: 2 }], later: { at: '2026-03-17T05:30:00Z', span: 3 }, unread: false,
  });
  assert.equal(
    say('2026-03-16'),
    '[At 05:30 on 16 March 2026 it said this]. [Another wording] was found at 05:30 on 17 March 2026, so the page may have changed later on 16 March.',
  );
  assert.deepEqual(linked('2026-03-16'), [2, 3]);
});

test('on the day on which a new wording is found, the old one may have stood there until shortly before', () => {
  assert.equal(
    say('2026-03-17'),
    '[At 05:30 on 17 March 2026 it said this]. [Another wording] was last seen at 05:30 on 16 March 2026, so the page may have said that until shortly before 05:30. The next reading found the same wording.',
  );
  assert.deepEqual(linked('2026-03-17'), [3, 2]);
});

test('a day between checks that found one wording is settled, unless its own check is missing', () => {
  assert.deepEqual(ask('2026-03-20'), { kind: 'settled', span: 3 });
  assert.match(say('2026-03-20'), /^\[What it said on 20 March 2026\]\. The check of that day found this wording/);
  assert.equal(ask('2026-03-20', ['2026-03-20']).kind, 'between');
});

test('the day of the last check is open until the next one', () => {
  assert.match(say('2026-03-24'), /^\[At 05:30 on 24 March 2026 it said this\]\. It has not been read since/);
  assert.match(say('2026-03-25'), /^This page was last read at 05:30 on 24 March 2026\. \[The wording at that time\] is the latest on record\. \[The live page\]/);
});

test('an archived copy taken in the small hours settles nothing about the rest of its day', () => {
  const night = [copy('2025-10-06T02:25:00Z', 'a'), copy('2026-11-18T10:00:00Z', 'b')];
  assert.equal(
    say('2025-10-06', night),
    '[At 03:25 on 6 October 2025 it said this]. [Another wording] was found at 10:00 on 18 November 2026, so the page may have changed later on 6 October 2025.',
  );
});

test('a copy taken at night in summer belongs to the day in London', () => {
  const night = [copy('2026-07-06T23:30:00Z', 'a'), copy('2026-07-20T10:00:00Z', 'a')];
  assert.equal(findWording(night, '2026-07-07').kind, 'read');
  assert.equal(findWording(night, '2026-07-06').kind, 'before-record');
});

test('both wordings of a day on which two readings differ are given, in their order', () => {
  const twice = [{ ...daily('2026-12-10', '2026-12-16', 'a'), confirmed: '2026-12-16T16:49:00Z' }, { ...daily('2026-12-16', '2026-12-18', 'b'), seen: '2026-12-16T17:10:00Z' }];
  assert.match(say('2026-12-16', twice), /^The page changed on 16 December 2026\. \[At 16:49 on 16 December 2026 it said this\], and \[at 17:10 on 16 December 2026 it said this\]\. The next reading found the same wording\.$/);
});

test('the finder names both wordings around a gap and chooses neither', () => {
  assert.deepEqual(ask('2026-01-20'), { kind: 'gap', before: { at: '2026-01-10T19:15:00Z', span: 0 }, after: { at: '2026-02-01T12:00:00Z', span: 1 } });
  assert.match(say('2026-01-20'), /falls in a gap.*cannot say which wording stood there.*\[The UK Government Web Archive\]/);
});

test('the same text on both sides of a day without a copy probably stood there, whatever the source', () => {
  assert.deepEqual(ask('2026-02-10'), { kind: 'between', span: 1, from: { at: '2026-02-01T12:00:00Z', span: 1 }, until: { at: '2026-02-20T12:00:00Z', span: 1 } });
  const sources = [copy('2026-02-01T12:00:00Z', 'b'), daily('2026-03-10', '2026-03-16', 'b')];
  assert.equal(findWording(sources, '2026-02-15').kind, 'between');
});

test('before its first text the record says nothing', () => {
  assert.match(say('2026-01-09'), /^The record of this page begins at 19:15 on 10 January 2026, so it cannot say what stood there on 9 January 2026\./);
});

test('versions that overlap in time are read in the order of time', () => {
  const overlap = [copy('2026-03-09T10:00:00Z', 'a', '2026-03-14T10:00:00Z'), copy('2026-03-10T19:15:00Z', 'a')];
  assert.equal(findWording(overlap, '2026-03-12').kind, 'between');
  assert.equal(findWording(overlap, '2026-03-10').kind, 'read');
});
