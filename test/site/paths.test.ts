import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveAddress, changeAnchor, relative, versionAddresses } from '../../src/site/paths.ts';

test('addresses are relative, so that the site works under any folder', () => {
  assert.equal(relative('', 'methods/'), 'methods/');
  assert.equal(relative('', ''), './');
  assert.equal(relative('page/pip/', ''), '../../');
  assert.equal(relative('page/pip/on/2026-12-16/', 'page/pip/'), '../../../../page/pip/');
});

test('a day names its first wording, and a later one of that day adds the time', () => {
  const first = '2026-12-11T05:17:00Z';
  const second = '2026-12-11T15:04:00Z';
  const early = versionAddresses('/pip', [first]);
  const late = versionAddresses('/pip', [second, first]);
  assert.equal(early.get(first), 'page/pip/on/2026-12-11/');
  assert.equal(late.get(first), early.get(first), 'an address that was cited has to stay');
  assert.equal(late.get(second), 'page/pip/on/2026-12-11-1504/');
});

test('the anchor of a change comes from its moment', () => {
  assert.equal(changeAnchor('/guidance/a@2026-12-16T17:11:00Z'), 'c2026-12-16T171100Z');
});

test('the official archive is asked for every copy of a page', () => {
  assert.equal(archiveAddress('/pip'), 'https://webarchive.nationalarchives.gov.uk/ukgwa/*/https://www.gov.uk/pip');
});
