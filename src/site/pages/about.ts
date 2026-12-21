import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_DIR } from '../../store.ts';
import { html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, PageMeta } from '../layout.ts';
import { REPOSITORY, SITE_URL } from '../paths.ts';
import type { SiteRecord } from '../record.ts';

/** The citation follows `CITATION.cff`, so that the site, the README and reference managers give the same one. */
function citation(): { year: string; version: string } {
  const cff = readFileSync(join(PROJECT_DIR, 'CITATION.cff'), 'utf8');
  const version = /^version: "([^"]+)"/m.exec(cff)?.[1];
  const year = /^date-released: "(\d{4})-/m.exec(cff)?.[1];
  if (!version || !year) throw new Error('CITATION.cff gives no version or no date of release.');
  return { year, version };
}

export function aboutPage(frame: Frame, record: SiteRecord): string {
  const meta: PageMeta = {
    address: 'about/',
    title: 'About',
    description: 'Why the record exists, who makes it, and how to have a mistake corrected or text removed.',
    section: 'about',
    quotes: false,
  };
  const to = linker(meta);
  const { year, version } = citation();
  const main = html`<header class="page-head">
<h1>About</h1>
<p class="lede">People act on what a government page says on the day they read it. Later, the page may say something else.</p>
</header>
<div class="prose">
<p>What It Said keeps the wording of ${record.pages.length} GOV.UK guidance pages, day by day, and shows each change next to what stood there before. It is meant for advisers, tax agents, caseworkers, journalists, fact-checkers and anybody whose case turns on what a page said when they acted on it.</p>
<p>GOV.UK is open about a great deal, and its content may be reused freely, which is what makes this record possible. Most of the pages in this record show no date, and few list their past changes. The record notes both the dates and the changes.</p>
<h2 id="independence">Independence</h2>
<p>The record is unofficial. It is not connected with GOV.UK, the Government Digital Service or any other public body. It takes no view on whether a change is good or bad. For what applies now, always read the live page. For legal advice, ask an adviser.</p>
<h2 id="privacy">Privacy</h2>
<p>The site sets no cookies, counts no visits and loads nothing from other sites. What you type into the search field stays in your browser. If you choose a theme, the choice holds in that tab until you close it, and the site stores nothing else in your browser. The host, GitHub Pages, keeps technical logs of its own.</p>
<h2 id="corrections">Corrections and removals</h2>
<p>To report a mistake or suggest a page, <a href="${REPOSITORY}/issues">open an issue on GitHub</a>. Issues are public, so please leave out personal details. For anything that should not be public, or if you have no account there, write to the author through <a href="https://pablobernabeu.github.io">pablobernabeu.github.io</a>. The aim is to reply within two working weeks.</p>
<p>Corrections are made by hand, by the author, and in the open. A wrong label or a misread passage is put right in the rules, and the record is then rebuilt, so that every entry with the same fault is corrected at once. Each correction is a dated change in the public history of the repository, and the issue that reported it says what was wrong. The entries on the site carry no note of their own about it.</p>
<p>Personal data are taken out of the record and off the site on request, also by hand. The reply to the request says what was removed and where copies may remain, such as in the history of the repository.</p>
<p>Every old wording carries a warning not to rely on it for what applies now. Where an old wording could still cause harm, it can be taken off the site on request in the same way.</p>
<h2 id="maker">Who makes it</h2>
<p>Developed by <a href="https://pablobernabeu.github.io">Pablo Bernabeu</a>. The rules for labels use the engine of a sister project, <a href="https://pablobernabeu.github.io/stillsays/">StillSays</a>, which compares a document with its translation or rewrite and shows where the meaning may have changed.</p>
<h2 id="cite">To cite the record</h2>
<p>Every recorded wording has an address that stays the same, and a sentence to cite it by. To cite the record as a whole, use: Bernabeu, P. (${year}). <i>What It Said</i> (Version ${version}) [Computer software]. ${SITE_URL}</p>
<h2 id="typefaces">Typefaces</h2>
<p>The typefaces are <a href="${to('assets/fonts/OFL-Spectral.txt')}">Spectral</a>, <a href="${to('assets/fonts/OFL-Inter.txt')}">Inter</a> and <a href="${to('assets/fonts/OFL-JetBrainsMono.txt')}">JetBrains Mono</a>, each under the SIL Open Font License.</p>
</div>`;
  return renderPage(frame, meta, main);
}
