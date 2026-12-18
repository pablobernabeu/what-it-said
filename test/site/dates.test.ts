import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, atOn, clock, datePair, day, daysBetween, longDate, months, weekStart } from '../../src/site/dates.ts';

test('dates are those of London, also in summer', () => {
  assert.equal(longDate('2026-07-06T23:30:00Z'), '7 July 2026');
  assert.equal(day('2026-07-06T23:30:00Z'), '2026-07-07');
  assert.equal(clock('2026-07-06T23:30:00Z'), '00:30');
  assert.equal(longDate('2026-12-16T23:30:00Z'), '16 December 2026');
});

test('days between two moments are counted by the calendar, across the change of the clocks', () => {
  assert.equal(daysBetween('2026-10-24T05:17:00Z', '2026-10-26T05:17:00Z'), 2);
  assert.equal(daysBetween('2026-12-10T23:59:00Z', '2026-12-11T00:01:00Z'), 1);
  assert.equal(daysBetween('2026-12-10T05:00:00Z', '2026-12-10T22:00:00Z'), 0);
});

test('a pair of dates names a shared year once', () => {
  assert.equal(datePair('2026-06-07T12:00:00Z', '2026-07-13T12:00:00Z'), '7 June and 13 July 2026');
  assert.equal(datePair('2025-10-14T12:00:00Z', '2026-12-16T12:00:00Z'), '14 October 2025 and 16 December 2026');
});

test('weeks begin on Monday', () => {
  assert.equal(weekStart('2026-12-14T05:00:00Z'), '2026-12-14');
  assert.equal(weekStart('2026-12-20T05:00:00Z'), '2026-12-14');
  assert.equal(weekStart('2027-01-01T05:00:00Z'), '2026-12-28');
  assert.equal(addDays('2026-12-28', 6), '2027-01-03');
});

test('a moment and a span of months are written out', () => {
  assert.equal(atOn('2026-07-06T23:30:00Z'), 'at 00:30 on 7 July 2026');
  assert.equal(months('2025-10-14T12:00:00Z', '2026-09-16T12:00:00Z'), 'Oct 2025 to Sep 2026');
  assert.equal(months('2026-11-02T12:00:00Z', '2026-11-18T12:00:00Z'), 'Nov 2026');
});
