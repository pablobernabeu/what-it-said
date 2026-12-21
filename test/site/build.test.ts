/** Builds the small invented record once and looks at the files that come out. */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { buildSite } from '../../src/build.ts';
import { checkLinks } from '../../src/site/check-links.ts';
import { SITE_URL } from '../../src/site/paths.ts';
import { PROJECT_DIR } from '../../src/store.ts';
import { exampleStore } from './record.ts';
import { readXml } from './xml.ts';
import type { Element } from './xml.ts';

const store = exampleStore();
const work = mkdtempSync(join(tmpdir(), 'what-it-said-site-'));
const dir = join(work, 'dist');
const read = (address: string): string => readFileSync(join(dir, address === '' || address.endsWith('/') ? `${address}index.html` : address), 'utf8');
const files = (): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((name) => name.replaceAll('\\', '/'));
const pages = (): string[] => files().filter((name) => name.endsWith('.html'));

before(async () => {
  await buildSite(dir, store);
});
after(() => {
  for (const folder of [work, store.dir]) rmSync(folder, { recursive: true, force: true });
});

test('no link within the site is broken', () => {
  const { links, problems } = checkLinks(dir);
  assert.deepEqual(problems, []);
  assert.ok(links > 100);
});

test('the checker notices a missing page, a missing place and a missing slash', () => {
  const file = join(dir, 'about', 'index.html');
  const whole = readFileSync(file, 'utf8');
  writeFileSync(file, whole.replace('</main>', '<a href="../nowhere/">a</a><a href="../methods/#nowhere">b</a><a href="../methods">c</a></main>'));
  const { problems } = checkLinks(dir);
  writeFileSync(file, whole);
  assert.equal(problems.length, 3, problems.join('\n'));
});

test('every page carries the security policy, the disclaimer and the licence, and asks nothing of other sites', () => {
  for (const name of pages()) {
    const page = read(name);
    assert.match(page, /<html lang="en-GB">/, name);
    assert.match(page, /<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; /, name);
    assert.match(page, /Unofficial and independent/, name);
    // These quote nothing from GOV.UK.
    if (!/^(?:404|(?:about|methods|week)\/index)\.html$/.test(name)) assert.match(page, /Contains public sector information licensed under the/, name);
    assert.equal(page.match(/<h1[ >]/g)?.length, 1, `${name} needs one title`);
    assert.doesNotMatch(page, /\s(?:style|onclick|onload)=/, name);
    assert.doesNotMatch(page, /<(?:script|img|iframe|source)[^>]+src="(?:https?:)?\/\//, name);
    for (const [link] of page.matchAll(/<link[^>]+rel="(?:stylesheet|icon|preload)"[^>]*>/g)) assert.doesNotMatch(link, /href="(?:https?:)?\/\//, name);
  }
});

test('the scripts of the site keep nothing beyond the tab', () => {
  const scripts = ['assets/theme.js', 'assets/site.js'].map(read).join('\n');
  assert.match(scripts, /sessionStorage\.setItem\("what-it-said-theme"/);
  // Clearing the key that version 0.2.0 kept is the only use of local storage left.
  assert.deepEqual(scripts.match(/localStorage\.\w+/g), ['localStorage.removeItem']);
  assert.doesNotMatch(scripts, /indexedDB|\bcaches\b|serviceWorker|document\.cookie|cookieStore/);
});

test('headings never skip a level', () => {
  for (const name of pages()) {
    const levels = [...read(name).matchAll(/<h([1-6])[ >]/g)].map((match) => Number(match[1]));
    levels.forEach((level, index) => assert.ok(index === 0 || level <= levels[index - 1]! + 1, `${name}: h${level} after h${levels[index - 1]}`));
  }
});

test('the home page dates archive copies as an interval and daily changes as a day', () => {
  const home = read('').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(home, /Between 10 March and 8 December 2026/);
  assert.match(home, /£73\.90 .*£76\.70/);
  assert.match(home, /Found on 10 December 2026 Checked at 05:17\. Last seen unchanged at 05:17 on 9 December\./);
  assert.match(home, /GOV\.UK withdrew the page/);
  assert.ok(home.indexOf('Found by the daily checks') < home.indexOf('Found on 10 December 2026'));
  assert.ok(home.indexOf('Found on 10 December 2026') < home.indexOf('Found by comparing archived copies'));
  assert.ok(home.indexOf('Found by comparing archived copies') < home.indexOf('Between 10 March and 8 December 2026'));
  assert.match(home, /Show minor edits too \( ?1 ?\)/);
});

test('the last check is the last run that read nearly all pages', () => {
  const home = read('').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(home, /Last check: 12 December 2026 at 05:20, with 6 of 6 pages read/);
  assert.match(read(''), /data-checked="2026-12-12T05:20:00Z"/);
});

test('a wording has its own address, its origin and a citation, and is kept from search engines', () => {
  const page = read('page/example-benefit/on/2026-03-10/');
  assert.match(page, /£73\.90/);
  assert.match(page, /curl -r 1000-1499 https:\/\/data\.commoncrawl\.org\/crawl-data\/CC-MAIN-2026-12\//);
  assert.match(page, /<meta name="robots" content="noindex/);
  assert.ok(page.replace(/<[^>]+>/g, '').includes(`${SITE_URL}page/example-benefit/on/2026-03-10/`));
  assert.ok(existsSync(join(dir, 'page/example-benefit/on/2026-12-11/index.html')));
});

test('one wording from two sources is counted once and leaves no gap', () => {
  const page = read('page/old-scheme/');
  assert.match(page, /One wording is on record/);
  assert.match(page, /None\. The same text from another source/);
  const copy = read('page/old-scheme/on/2026-10-02/').replace(/<[^>]+>/g, '');
  assert.match(copy, /This is the latest wording on record/);
  assert.match(copy, /The same wording was last seen at 05:17 on 12 December 2026\./);
  assert.doesNotMatch(copy, /Another wording was found/);
});

test('titles and words with markup in them are shown as they are', () => {
  const page = read('page/guidance/forms-and-fees/');
  assert.match(page, /Forms &amp; &lt;fees&gt;/);
  assert.doesNotMatch(page, /<fees>/);
  assert.match(read('page/guidance/forms-and-fees/on/2026-12-08/'), /Use the &lt;form&gt; &amp; pay/);
});

const child = (element: Element, name: string): Element => {
  const found = element.children.filter((candidate) => candidate.name === name);
  assert.equal(found.length, 1, `${element.name} needs one ${name}`);
  return found[0]!;
};
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

test('feeds are valid Atom', () => {
  const feeds = files().filter((name) => name.endsWith('feed.xml'));
  assert.ok(feeds.includes('feed.xml') && feeds.includes('topic/benefits/feed.xml') && feeds.includes('page/example-benefit/feed.xml'));
  assert.ok(feeds.includes('archived/feed.xml'));
  for (const name of feeds) {
    const feed = readXml(read(name));
    assert.equal(feed.name, 'feed');
    assert.equal(feed.attributes['xmlns'], 'http://www.w3.org/2005/Atom');
    assert.equal(child(feed, 'id').text, SITE_URL + name);
    assert.ok(child(feed, 'title').text);
    assert.match(child(feed, 'updated').text, MOMENT);
    assert.ok(child(child(feed, 'author'), 'name').text);
    assert.ok(feed.children.some((link) => link.name === 'link' && link.attributes['rel'] === 'self' && link.attributes['href'] === SITE_URL + name));
    const entries = feed.children.filter((element) => element.name === 'entry');
    const ids = entries.map((entry) => child(entry, 'id').text);
    assert.equal(new Set(ids).size, ids.length, `${name} repeats an id`);
    for (const entry of entries) {
      assert.ok(child(entry, 'title').text && child(entry, 'title').text.length < 120, child(entry, 'title').text);
      assert.match(child(entry, 'updated').text, MOMENT);
      assert.ok(child(entry, 'link').attributes['href']?.startsWith(SITE_URL));
      assert.equal(child(entry, 'content').attributes['type'], 'html');
    }
  }
});

const text = (address: string): string => read(address).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

test('the main feed holds daily changes, and those from Common Crawl have a feed of their own', () => {
  const titles = (name: string): string[] => readXml(read(name)).children.filter(({ name: kind }) => kind === 'entry').map((entry) => child(entry, 'title').text);
  assert.ok(titles('feed.xml').some((title) => title.includes('£80.10')));
  assert.ok(!titles('feed.xml').some((title) => title.includes('£73.90')));
  assert.deepEqual(titles('archived/feed.xml'), ['Mar 2026 to Dec 2026: Example Benefit: ‘Standard, £73.90’ became ‘Standard, £76.70’']);
  assert.ok(titles('page/example-benefit/feed.xml').some((title) => title.startsWith('Mar 2026 to Dec 2026: ')));
});

test('the site says what readers can see of a date, and marks only a date that they saw stand still', () => {
  const [unseen, seen] = [read('page/example-benefit/'), read('page/guidance/example-fees/')];
  assert.match(unseen, /<p class="standing-date">In GOV\.UK’s data, the date of the last major update was 6 November 2024 before and after\. The page shows no date\.<\/p>/);
  assert.match(unseen, /6 November 2024 <span class="quiet-note">\(not shown on the page\)/);
  assert.doesNotMatch(unseen, /unmoved/);
  assert.match(seen, /<p class="standing-date unmoved">The date shown on the page stayed at 6 November 2024\.<\/p>/);
  assert.match(text('page/guidance/paying-the-wage/overview/'), /6 November 2024 \(the page shows another date\)/);
  for (const name of pages()) assert.doesNotMatch(read(name), /public date/i, name);
});

test('no page says that GOV.UK did not record an edit as major, since its date cannot show that', () => {
  for (const name of pages()) assert.doesNotMatch(read(name), /last major update was still|did not record it as a major|recorded none of them as a major|published as minor, and nothing more/, name);
  assert.match(text('week/2026-12-07/'), /Neither GOV\.UK’s date of the last major update nor its change history moved with any of them\./);
});

test('a note of GOV.UK’s dated between two readings stands beside the change, in the feed and in the downloads', () => {
  const note = /<p class="standing-date govuk-note">GOV\.UK’s note of 6 April 2026: <q>Rates for 2026 to 2027 added\.<\/q><\/p>/;
  assert.match(read('page/example-benefit/'), note);
  assert.match(read('topic/benefits/'), note);
  assert.match(read('archived/feed.xml'), /GOV\.UK’s note of 6 April 2026: &lt;q&gt;Rates for 2026 to 2027 added\./);
  // Only the change from the copy to the daily record spans the date of the note.
  assert.equal(read('page/example-benefit/').match(/govuk-note/g)?.length, 1);
  const { changes } = JSON.parse(read('data/changes.json')) as { changes: { id: string; notesBetween: unknown[] }[] };
  assert.deepEqual(changes.find(({ id }) => id === '/example-benefit@2026-12-08T05:17:00Z')?.notesBetween, [{ date: '2026-04-06T09:30:00Z', note: 'Rates for 2026 to 2027 added.' }]);
  assert.match(read('data/changes.csv'), /,2026-04-06T09:30:00Z \| Rates for 2026 to 2027 added\.,/);
  assert.match(text('methods/'), /and since 12 December 2026 every note of the history that it reads\./);
});

test('a change is placed more closely where GOV.UK says when it last sent the page out', () => {
  assert.match(text('page/guidance/example-fees/'), /GOV\.UK last sent the page out at 16:57 on 9 December 2026, so the new wording was there by then\./);
});

test('a page that swings between two wordings is one entry in the lists, and says so', () => {
  const ledger = text('topic/work/');
  assert.equal(ledger.match(/You must pay/g)?.length, 1);
  assert.match(ledger, /The wording of 9 December 2026 returned\. The page changed three times between the same two wordings within a fortnight\./);
  assert.equal(read('page/swinging/').match(/<article class="change/g)?.length, 3);
});

test('changes that wait for a person are announced and shown nowhere', () => {
  assert.match(text(''), /The check of 12 December 2026 found changes on one page at once\. They are held back until a person has looked at them\./);
  for (const name of files().filter((file) => !file.includes('/on/') && /\.(?:html|xml|json|csv)$/.test(file))) assert.doesNotMatch(read(name), /Template fault/, name);
  assert.match(text('page/guidance/paying-the-wage/overview/'), /Waiting to be checked/);
  assert.match(text('page/guidance/paying-the-wage/overview/on/2026-12-12/'), /this text may be faulty/);
});

test('a section of a manual is listed with the name of the manual', () => {
  assert.match(text('pages/'), /Paying the wage: Overview/);
  assert.match(read('assets/search.json'), /Paying the wage: Overview/);
});

test('a citation names whoever made the copy', () => {
  const archived = text('page/example-benefit/on/2026-03-10/');
  assert.match(archived, /as copied by Common Crawl on 10 March 2026/);
  assert.match(archived, /GOV\.UK, ‘Example Benefit’, https:\/\/www\.gov\.uk\/example-benefit, wording in a copy taken by Common Crawl on 10 March 2026 at 19:15 UK time\. Kept by What It Said, /);
  const daily = text('page/example-benefit/on/2026-12-08/');
  assert.match(daily, /as read from GOV\.UK on 8 December 2026/);
  assert.match(daily, /wording read from GOV\.UK on 8 December 2026 at 05:17 UK time and last seen unchanged on 9 December 2026\. Kept by What It Said, /);
});

test('the layer of the record has its own licence beside that of GOV.UK', () => {
  for (const address of ['data/', 'feed.xml', 'data/changes.json']) assert.match(read(address), /Pablo Bernabeu, under (?:the )?(?:<a[^>]*>)?(?:the )?Creative Commons Attribution 4\.0 licence/, address);
  assert.match(text('data/'), /Some content on GOV\.UK may belong to others/);
});

test('the about page says how to have a mistake corrected, in public and in private', () => {
  const page = read('about/');
  assert.match(page, /<h2 id="corrections">Corrections and removals<\/h2>/);
  assert.match(page, /github\.com\/pablobernabeu\/what-it-said\/issues/);
  assert.match(page, /<a href="https:\/\/pablobernabeu\.github\.io">pablobernabeu\.github\.io<\/a>/);
  assert.match(page, /within two working weeks/);
});

test('the about page cites the record as CITATION.cff and the README do', () => {
  const cff = readFileSync(join(PROJECT_DIR, 'CITATION.cff'), 'utf8');
  const version = /^version: "([^"]+)"/m.exec(cff)![1]!;
  const sentence = `Bernabeu, P. (${/^date-released: "(\d{4})/m.exec(cff)![1]}). <i>What It Said</i> (Version ${version}) [Computer software]. ${SITE_URL}`;
  assert.ok(read('about/').includes(sentence), sentence);
  assert.ok(readFileSync(join(PROJECT_DIR, 'README.md'), 'utf8').includes(`(Version ${version}) [Computer software]`));
});

test('package.json, its lock file and the changelog give the version and date of CITATION.cff', () => {
  const cff = readFileSync(join(PROJECT_DIR, 'CITATION.cff'), 'utf8');
  const [version, released] = [/^version: "([^"]+)"/m.exec(cff)![1]!, /^date-released: "([^"]+)"/m.exec(cff)![1]!];
  const manifest = JSON.parse(readFileSync(join(PROJECT_DIR, 'package.json'), 'utf8')) as { version: string };
  const lock = JSON.parse(readFileSync(join(PROJECT_DIR, 'package-lock.json'), 'utf8')) as { version: string; packages: Record<string, { version?: string }> };
  assert.deepEqual([manifest.version, lock.version, lock.packages['']?.version], [version, version, version]);
  assert.ok(readFileSync(join(PROJECT_DIR, 'CHANGELOG.md'), 'utf8').includes(`\n## [${version}] - ${released}\n`), `${version} of ${released}`);
});

test('a shared link has a title with the name of the project and a picture', () => {
  assert.match(read(''), /<meta property="og:title" content="What It Said: a dated record/);
  const [, image] = /<meta property="og:image" content="([^"]+)"/.exec(read(''))!;
  const picture = readFileSync(join(dir, image!.slice(SITE_URL.length)));
  assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [1200, 630]);
});

test('minor edits stay out of the shared feeds and in the feed of their page', () => {
  assert.doesNotMatch(read('feed.xml'), /The form is longer now/);
  assert.match(read('page/example-benefit/feed.xml'), /The form is longer now/);
});

/** Reads CSV as RFC 4180 has it. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let line: string[] = [];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/g)) {
    line.push(quoted?.replaceAll('""', '"') ?? plain!);
    if (end === ',') continue;
    rows.push(line);
    line = [];
  }
  return rows;
}

test('tables have the same number of cells in every row, and the JSON holds the same changes', () => {
  for (const name of ['data/changes.csv', 'data/versions.csv']) {
    const [head, ...rows] = readCsv(read(name));
    assert.ok(rows.length > 0);
    for (const cells of rows) assert.equal(cells.length, head!.length, name);
  }
  const [head, ...rows] = readCsv(read('data/changes.csv'));
  const ids = new Set(rows.map((cells) => cells[head!.indexOf('change_id')]));
  const { changes } = JSON.parse(read('data/changes.json')) as { changes: { id: string }[] };
  assert.deepEqual([...ids], changes.map(({ id }) => id));
});

test('every column of a table is explained on the data page', () => {
  const page = read('data/');
  for (const name of ['data/changes.csv', 'data/versions.csv']) {
    for (const column of readCsv(read(name))[0]!) assert.ok(page.includes(column), `${column} of ${name}`);
  }
});

test('a build empties only the folder of an earlier build', async () => {
  const other = join(work, 'other');
  await buildSite(other, store);
  rmSync(join(other, '.nojekyll'));
  await assert.rejects(buildSite(other, store), /no build has written/);
  assert.ok(existsSync(join(other, 'index.html')));
});
