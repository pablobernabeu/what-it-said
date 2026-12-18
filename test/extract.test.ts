import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExtractError, extractPage } from '../src/extract.ts';
import { extractWebPage } from '../src/page-html.ts';
import { fixture, item } from './fixtures.ts';

const texts = (name: string): string[] => extractPage(item(name)).blocks.map((block) => `${block.kind}: ${block.text}`);

const includes = (lines: string[], ...expected: string[]): void => {
  for (const line of expected) assert.ok(lines.includes(line), `missing '${line}' in\n${lines.join('\n')}`);
};

test('a guide gives its title and every part', () => {
  const page = extractPage(item('guide'));
  assert.equal(page.title, "Blind Person's Allowance");
  assert.equal(page.publicUpdatedAt, '2016-02-16T16:53:59Z');
  assert.equal(extractPage({ ...item('guide'), updated_at: '2026-12-03T17:08:51+00:00' }).sentOutAt, '2026-12-03T17:08:51Z');
  assert.deepEqual(page.blocks[0], { kind: 'heading', text: "Blind Person's Allowance", level: 1 });
  assert.ok(page.blocks.filter((block) => block.kind === 'part').length >= 3);
  assert.ok(page.blocks.some((block) => block.kind === 'table-row' && block.text.includes('£')));
});

test('a start page gives its introduction, its button and the text around it', () => {
  assert.deepEqual(texts('transaction'), [
    'heading: Visa fees',
    'paragraph: Use this tool to work out the cost of your UK visa application.',
    'paragraph: Start now on the Home Office website',
    'heading: Before you start',
    'paragraph: You can check what visa you need to come to the UK - such as a work, study or visit visa.',
  ]);
});

test('other short page types give their visible text', () => {
  includes(texts('local-transaction'), 'paragraph: You’ll get a discount on your bill if you’re eligible.');
  includes(
    texts('smart-answer'),
    'paragraph: Find out who is entitled to a share of someone’s money, property and possessions if they die without making a will.',
  );
  assert.ok(!texts('smart-answer').some((line) => line.includes('Where did the deceased live')));
  includes(texts('simple-smart-answer'), "list-item: You're self-employed (for example, a sole trader)");
  includes(texts('step-by-step'), 'heading: Register the death', 'list-item: the death happened outside the UK');
  assert.ok(texts('manual-section').length > 3);
});

test('a detailed guide opens with its summary and the nations it applies to', () => {
  const page = extractPage(item('detailed-guide'));
  assert.equal(page.blocks[1]?.kind, 'paragraph');
  assert.deepEqual(page.blocks[2], { kind: 'callout', text: 'Applies to England' });
  assert.match(page.latestChangeNote?.date ?? '', /^20\d\d-\d\d-\d\dT[\d:]+Z$/);
});

test('a publication lists the titles of its documents and leaves out their size', () => {
  const lines = texts('publication');
  includes(lines, 'heading: Documents');
  assert.ok(lines.at(-1)?.startsWith('list-item: '));
});

test('a fee table in a publication has one row per block and no footnote marks', () => {
  includes(texts('html-publication'), 'table-row: Visit visa – long up to 2 years | £506 | £506 | £0');
});

test('a calendar gives its dates in words', () => {
  const page = extractPage({ ...item('guide'), title: 'UK bank holidays', schema_name: 'calendar', document_type: 'calendar', details: JSON.parse(fixture('bank-holidays-feed.json')) as Record<string, unknown> });
  const lines = page.blocks.map((block) => block.text);
  includes(lines, 'England and Wales', 'Northern Ireland', '30 March 2029 | Good Friday', '3 January 2028 | New Year’s Day | Substitute day');
});

test('a page of an unknown type or without text is refused', () => {
  assert.throws(() => extractPage({ ...item('guide'), schema_name: 'travel_advice' }), ExtractError);
  assert.throws(() => extractPage({ ...item('guide'), details: { parts: [] } }), ExtractError);
});

test('web pages give the same blocks as the API', () => {
  for (const [api, web] of [['guide', 'guide-print.html'], ['answer', 'answer.html']] as const) {
    const fromApi = extractPage(item(api));
    const fromWeb = extractWebPage(fixture(web));
    assert.deepEqual(fromWeb.blocks, fromApi.blocks);
    assert.equal(fromWeb.publicUpdatedAt, fromApi.publicUpdatedAt);
    assert.equal(fromWeb.title, fromApi.title);
  }
});

test('a web page that was cut short is refused', () => {
  const html = fixture('answer.html');
  assert.throws(() => extractWebPage(html.slice(0, html.indexOf('</main>'))), ExtractError);
});
