/**
 * Builds the site from the record: `node src/build.ts` writes `dist/`, and
 * `node src/build.ts --out <folder>` another folder.
 *
 * Every page is written anew, since the date of the last check stands on all of
 * them. Nothing is fetched.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build as bundle, transform } from 'esbuild';
import { renderFeed } from './site/feed.ts';
import { readSample, SAMPLE_FILE } from './site/label-check.ts';
import type { Frame } from './site/layout.ts';
import { changesCsv, changesJson, versionsCsv } from './site/open-data.ts';
import { aboutPage } from './site/pages/about.ts';
import { allPagesPage } from './site/pages/all-pages.ts';
import { dataPage } from './site/pages/data.ts';
import type { Download } from './site/pages/data.ts';
import { homePage } from './site/pages/home.ts';
import { methodsPage } from './site/pages/methods.ts';
import { notFoundPage } from './site/pages/not-found.ts';
import { pagePage } from './site/pages/page.ts';
import { searchIndex } from './site/pages/search.ts';
import { topicPage } from './site/pages/topic.ts';
import { versionPage } from './site/pages/version.ts';
import { weekPage, weeksPage } from './site/pages/week.ts';
import { absolute, ARCHIVED_FEED, topicAddress, weekAddress } from './site/paths.ts';
import { readRecord } from './site/record.ts';
import type { SiteRecord } from './site/record.ts';
import { PROJECT_DIR, Store } from './store.ts';

export const DIST_DIR = join(PROJECT_DIR, 'dist');
const STATIC_DIR = join(PROJECT_DIR, 'site');

/** Files open at the same time. On Windows each one waits for the virus scanner, so writing them in turn takes minutes. */
const AT_ONCE = 32;

/** The files of the site, and their sizes by the kind of thing they are, for the report at the end. */
class Output {
  readonly dir: string;
  readonly sizes = new Map<string, { files: number; bytes: number }>();
  private readonly waiting: { file: string; content: string | Uint8Array }[] = [];

  constructor(dir: string) {
    this.dir = dir;
  }

  /** An address that ends in a slash is a folder with an index page. */
  write(kind: string, address: string, content: string | Uint8Array): number {
    const file = join(this.dir, address === '' || address.endsWith('/') ? `${address}index.html` : address);
    this.waiting.push({ file, content });
    const bytes = Buffer.byteLength(content);
    const size = this.sizes.get(kind) ?? { files: 0, bytes: 0 };
    this.sizes.set(kind, { files: size.files + 1, bytes: size.bytes + bytes });
    return bytes;
  }

  async finish(): Promise<void> {
    const files = this.waiting[Symbol.iterator]();
    const writer = async (): Promise<void> => {
      for (const { file, content } of files) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, writer));
  }
}

async function writeAssets(out: Output): Promise<Frame['assets']> {
  const script = await bundle({
    entryPoints: [join(PROJECT_DIR, 'src', 'site', 'client.ts')],
    bundle: true,
    format: 'esm',
    target: 'es2020',
    minify: true,
    charset: 'utf8',
    write: false,
  });
  const styles = await bundle({
    entryPoints: [join(STATIC_DIR, 'styles.css')],
    minify: true,
    // The fonts keep their names, because the stylesheet stands beside them.
    external: ['*.woff2'],
    bundle: true,
    target: ['chrome105', 'firefox121', 'safari15.4'],
    write: false,
  });
  const theme = await transform(readFileSync(join(STATIC_DIR, 'theme.js'), 'utf8'), { minify: true });
  const version = (content: string | Uint8Array): string => createHash('sha256').update(content).digest('hex').slice(0, 10);
  const [js, css] = [script.outputFiles[0]!.contents, styles.outputFiles[0]!.contents];
  out.write('assets', 'assets/site.js', js);
  out.write('assets', 'assets/styles.css', css);
  out.write('assets', 'assets/theme.js', theme.code);
  for (const name of ['icon.svg', 'social.png']) out.write('assets', `assets/${name}`, readFileSync(join(STATIC_DIR, name)));
  for (const name of readdirSync(join(STATIC_DIR, 'fonts'))) {
    if (/\.(?:woff2|txt)$/.test(name)) out.write('assets', `assets/fonts/${name}`, readFileSync(join(STATIC_DIR, 'fonts', name)));
  }
  return { styles: `assets/styles.css?v=${version(css)}`, script: `assets/site.js?v=${version(js)}`, theme: `assets/theme.js?v=${version(theme.code)}` };
}

function writeFeeds(out: Output, record: SiteRecord): void {
  const updated = record.lastCheck.finished;
  const feed = (address: string, title: string, subtitle: string, page: string, entries: SiteRecord['changes']): void => {
    out.write('feeds', address, renderFeed({ address, title: `What It Said: ${title}`, subtitle, page, entries, updated }));
  };
  const daily = record.daily.filter((entry) => entry.shown);
  const news = 'Changes of wording found by the daily checks of an unofficial, independent record of GOV.UK guidance';
  feed('feed.xml', 'all topics', news, '', daily);
  for (const topic of record.topics) {
    const address = topicAddress(topic.id);
    feed(`${address}feed.xml`, topic.name, news, address, daily.filter((entry) => entry.page.topic.id === topic.id));
  }
  feed(ARCHIVED_FEED, 'changes found in archived copies', 'Changes of wording between a copy that Common Crawl made and the next reading of the page, another copy or the first daily check, dated by the two readings. Many of them are months old when they are found', '', record.archived.filter((entry) => entry.shown));
  for (const page of record.pages) {
    const entries = page.changes.filter((entry) => !entry.superseded);
    feed(`${page.address}feed.xml`, page.title, 'Every recorded change of one page, in an unofficial, independent record of GOV.UK guidance', page.address, entries);
  }
}

function writeDownloads(out: Output, record: SiteRecord): Download[] {
  const files: [string, string][] = [
    ['data/changes.csv', changesCsv(record)],
    ['data/changes.json', changesJson(record)],
    ['data/versions.csv', versionsCsv(record)],
  ];
  if (existsSync(SAMPLE_FILE)) files.push(['data/labels-sample.json', readFileSync(SAMPLE_FILE, 'utf8')]);
  return files.map(([address, content]) => ({ address, bytes: out.write('downloads', address, content) }));
}

/** Old wordings are left out, as they are hidden from search engines. */
const siteMap = (addresses: string[]): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses.map((address) => `<url><loc>${absolute(address)}</loc></url>`).join('\n')}\n</urlset>\n`;

/** Keeps GitHub Pages from running the files through Jekyll, and marks the folder as one that a build may empty. */
const MARK = '.nojekyll';

/** Empties the folder of an earlier build. Any other folder with files in it is left alone. */
function clear(dir: string): void {
  if (existsSync(dir) && readdirSync(dir).length > 0 && !existsSync(join(dir, MARK))) {
    throw new Error(`${dir} holds files that no build has written.`);
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, MARK), '');
}

export async function buildSite(dir = DIST_DIR, store = new Store()): Promise<Output> {
  const record = readRecord(store);
  clear(dir);
  const out = new Output(dir);
  const frame: Frame = { lastCheck: record.lastCheck.finished, assets: await writeAssets(out) };
  const listed: string[] = [];
  const page = (kind: string, address: string, content: string): void => {
    out.write(kind, address, content);
    listed.push(address);
  };

  page('other pages', '', homePage(frame, record));
  page('other pages', 'pages/', allPagesPage(frame, record));
  for (const topic of record.topics) page('other pages', topicAddress(topic.id), topicPage(frame, record, topic));
  page('other pages', 'week/', weeksPage(frame, record));
  record.weeks.forEach((week, index) => page('other pages', weekAddress(week.monday), weekPage(frame, record, index)));
  page('other pages', 'methods/', methodsPage(frame, record, readSample()));
  page('other pages', 'data/', dataPage(frame, writeDownloads(out, record)));
  page('other pages', 'about/', aboutPage(frame, record));
  for (const entry of record.pages) {
    page('pages with changes', entry.address, pagePage(frame, entry));
    entry.versions.forEach((version, index) => out.write('full wordings', version.address, versionPage(frame, entry, index)));
  }
  writeFeeds(out, record);
  out.write('other pages', '404.html', notFoundPage(frame));
  out.write('assets', 'assets/search.json', searchIndex(record));
  out.write('assets', 'sitemap.xml', siteMap(listed));
  await out.finish();
  return out;
}

const megabytes = (bytes: number): string => `${(bytes / 1_000_000).toFixed(2)} MB`;

async function main(): Promise<void> {
  const started = performance.now();
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  const { sizes } = await buildSite(values.out ? resolve(values.out) : DIST_DIR);
  for (const [kind, { files, bytes }] of sizes) console.log(`${kind.padEnd(20)} ${String(files).padStart(5)} files ${megabytes(bytes).padStart(10)}`);
  const all = [...sizes.values()];
  const total = (key: 'files' | 'bytes'): number => all.reduce((sum, size) => sum + size[key], 0);
  console.log(`${'in all'.padEnd(20)} ${String(total('files')).padStart(5)} files ${megabytes(total('bytes')).padStart(10)} in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

if (import.meta.main) await main();
