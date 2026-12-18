import assert from 'node:assert/strict';
import { test } from 'node:test';
import { search } from '../../src/site/find-page.ts';
import type { SearchIndex } from '../../src/site/find-page.ts';
import { SEARCH_TERMS } from '../../src/site/search-terms.ts';
import { readPages } from '../../src/store.ts';

const index: SearchIndex = {
  topics: [['Benefits', 'topic/benefits/'], ['Visas and settlement', 'topic/visas/']],
  pages: [
    ['Personal Independence Payment (PIP)', 'page/pip/', 0, ['Daily living part']],
    ['Carer’s Allowance', 'page/carers-allowance/', 0, ['Effect on other benefits']],
    ['Student visa', 'page/student-visa/', 1, ['Share codes and eVisas']],
    ['Visit the UK as a Standard Visitor', 'page/standard-visitor/', 1, []],
  ],
  terms: [[['section 21', 'no-fault eviction'], [3]], [['uc'], [1, 0]]],
};
const found = (query: string): string[] => search(index, query).map(({ address }) => address);

test('search looks at the beginnings of words, in any order and without regard to apostrophes', () => {
  assert.deepEqual(found('payment pers'), ['page/pip/']);
  assert.deepEqual(found("carer's"), ['page/carers-allowance/']);
  assert.deepEqual(found('carers'), ['page/carers-allowance/']);
  assert.deepEqual(found('ayment'), []);
  assert.deepEqual(found('  '), []);
});

test('search lists a topic first, then titles, then pages that fit by their topic', () => {
  assert.deepEqual(found('visa'), ['topic/visas/', 'page/student-visa/', 'page/standard-visitor/']);
});

test('search takes a GOV.UK address, also of one part of a guide', () => {
  assert.deepEqual(found('https://www.gov.uk/pip/eligibility'), ['page/pip/']);
  assert.deepEqual(found('gov.uk/student-visa'), ['page/student-visa/']);
  assert.deepEqual(found('https://www.gov.uk/pipes'), []);
});

test('search knows short forms and everyday terms, also when they are typed in part', () => {
  assert.deepEqual(found('UC'), ['page/carers-allowance/', 'page/pip/']);
  assert.deepEqual(found('Section 21'), ['page/standard-visitor/']);
  assert.deepEqual(found('no fault evic'), ['page/standard-visitor/']);
});

test('search finds words of headings last, and says under which heading', () => {
  assert.deepEqual(found('daily living'), ['page/pip/']);
  assert.equal(search(index, 'daily living')[0]!.note, 'Benefits, under ‘Daily living part’');
  assert.deepEqual(found('evisas'), ['page/student-visa/']);
});

test('every term leads to pages on record, and none stands twice', () => {
  const known = new Set(readPages().pages.map(({ path }) => path));
  for (const [terms, paths] of SEARCH_TERMS) assert.deepEqual(paths.filter((path) => !known.has(path)), [], terms[0]);
  const all = SEARCH_TERMS.flatMap(([terms]) => terms);
  assert.deepEqual(all.filter((term, at) => all.indexOf(term) !== at), []);
});

test('the terms that advisers use most are in the list', () => {
  const all = new Set(SEARCH_TERMS.flatMap(([terms]) => terms));
  for (const term of ['pip', 'uc', 'ilr', 'ssp', 'brp', 'ni', 'hmo', 'section 21', 'section 8', 'no-fault eviction', 'right to rent', 'council tax band']) assert.ok(all.has(term), term);
});
