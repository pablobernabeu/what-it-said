import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExtractError, extractPage } from '../src/extract.ts';
import { extractWebPage } from '../src/page-html.ts';
import { fixture, item } from './fixtures.ts';

const FIRST_PAGE = fixture('guide-first-page.html');

test('the first page of a guide gives the blocks of the whole guide, as the API does', () => {
  const [fromWeb, fromApi] = [extractWebPage(FIRST_PAGE), extractPage(item('guide'))];
  assert.deepEqual(fromWeb.blocks, fromApi.blocks);
  assert.equal(fromWeb.title, fromApi.title);
  assert.equal(fromWeb.publicUpdatedAt, fromApi.publicUpdatedAt);
});

test('a copy from the web keeps the moment at which GOV.UK had last sent the page out', () => {
  assert.equal(extractWebPage(FIRST_PAGE).sentOutAt, '2026-12-03T17:08:51Z');
  assert.equal(extractWebPage(FIRST_PAGE.replace(/<meta name="govuk:updated-at"[^>]*>/, '')).sentOutAt, null);
});

test('a description that disagrees with the visible page is refused', () => {
  const visible = FIRST_PAGE.lastIndexOf('It means you can earn more');
  const otherText = `${FIRST_PAGE.slice(0, visible)}It meant you could earn more${FIRST_PAGE.slice(visible + 26)}`;
  assert.throws(() => extractWebPage(otherText), /differs from the visible text/);

  const otherParts = FIRST_PAGE.replace('>How to claim</a>', '>How to apply</a>');
  assert.notEqual(otherParts, FIRST_PAGE);
  assert.throws(() => extractWebPage(otherParts), /lists other parts/);
});

test('a page with a single part of a guide is no copy of the guide', () => {
  const start = FIRST_PAGE.indexOf('<script type="application/ld+json">');
  const end = FIRST_PAGE.indexOf('</script>', start);
  assert.throws(() => extractWebPage(FIRST_PAGE.slice(0, start) + FIRST_PAGE.slice(end)), ExtractError);
});
