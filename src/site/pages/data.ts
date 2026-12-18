import { html } from '../html.ts';
import type { Html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, PageMeta } from '../layout.ts';
import { CHANGE_COLUMNS, VERSION_COLUMNS } from '../open-data.ts';
import { REPOSITORY } from '../paths.ts';

export interface Download {
  address: string;
  bytes: number;
}

const size = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

const dictionary = (columns: Record<string, string>): Html => html`<div class="scroll"><table class="dictionary">
<thead><tr><th scope="col">Column</th><th scope="col">Meaning</th></tr></thead>
<tbody>
${Object.entries(columns).map(([name, meaning]) => html`<tr><th scope="row"><code>${name}</code></th><td>${meaning}</td></tr>\n`)}</tbody>
</table></div>`;

export function dataPage(frame: Frame, downloads: Download[]): string {
  const meta: PageMeta = {
    address: 'data/',
    title: 'Data',
    description: 'Every recorded change and wording as open data, in CSV and JSON, with a data dictionary.',
    section: 'data',
    quotes: true,
  };
  const to = linker(meta);
  const link = (address: string, text: string): Html => {
    const file = downloads.find((download) => download.address === address);
    return html`<a href="${to(address)}">${text}</a> (${size(file?.bytes ?? 0)})`;
  };
  const main = html`<header class="page-head">
<h1>Data</h1>
<p class="lede">The whole record can be downloaded and reused. The files are renewed whenever the site is.</p>
</header>
<div class="prose">
<ul class="downloads">
<li>Changes, one row for each changed passage: ${link('data/changes.csv', 'changes.csv')}</li>
<li>Changes with the links of each passage: ${link('data/changes.json', 'changes.json')}</li>
<li>Wordings on record, with dates, source and checksum: ${link('data/versions.csv', 'versions.csv')}</li>
</ul>
<p>The files are in UTF-8. The full text of each wording is on its own page of this site. The same text as JSON is <a href="${REPOSITORY}/tree/main/data">in the repository</a>, and the table of wordings gives the address of each file.</p>
<h2 id="changes">Columns of changes.csv</h2>
${dictionary(CHANGE_COLUMNS)}
<p>In changes.json each change is one entry with the same facts, and its passages are a list with the links of each passage.</p>
<h2 id="versions">Columns of versions.csv</h2>
${dictionary(VERSION_COLUMNS)}
<h2 id="licence">Licence</h2>
<p>Most of the wording is Crown copyright and is reused under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>. Some content on GOV.UK may belong to others, and that licence does not cover it.</p>
<p>The dates, labels and summaries that the record adds are by Pablo Bernabeu, under the <a href="https://creativecommons.org/licenses/by/4.0/">Creative Commons Attribution 4.0 licence</a>. If you publish something based on the data, please name What It Said and keep the attribution to GOV.UK. The program behind the record is free software under the MIT licence.</p>
</div>`;
  return renderPage(frame, meta, main);
}
