/** The frame around every page: head, masthead, banner and footer. */

import { html, nothing } from './html.ts';
import type { Html } from './html.ts';
import { longDate } from './dates.ts';
import { absolute, relative, REPOSITORY, SITE_URL } from './paths.ts';

/** What every page needs to know about the build. */
export interface Frame {
  /** When the last successful check ended. */
  lastCheck: string;
  /** Changes with the styles and scripts, so that browsers fetch them anew. */
  assets: { styles: string; script: string; theme: string };
}

export interface PageMeta {
  /** Address within the site, '' for the home page. */
  address: string;
  title: string;
  description: string;
  section?: 'latest' | 'pages' | 'weeks' | 'methods' | 'data' | 'about';
  feed?: { address: string; title: string };
  /** The page shows text from GOV.UK, so it carries the attribution. */
  quotes: boolean;
  /** Old wordings stay out of search engines, where they could pass for current guidance. */
  hideFromSearch?: boolean;
  /** Served for any address, at any depth, so its links start at the root of the site. */
  anyDepth?: boolean;
}

/**
 * Nothing may be loaded from or sent to another site. `style-src` has no
 * 'unsafe-inline', so styles live in the stylesheet only.
 */
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
].join('; ');

const SECTIONS = [
  ['latest', 'Latest', ''],
  ['pages', 'Pages', 'pages/'],
  ['weeks', 'Weekly', 'week/'],
  ['methods', 'Methods', 'methods/'],
  ['data', 'Data', 'data/'],
  ['about', 'About', 'about/'],
] as const;

/** Drawn from the site itself by e2e/make-image.ts. Previews of shared links show it. */
const SOCIAL_IMAGE = {
  address: 'assets/social.png',
  width: 1200,
  height: 630,
  alt: 'What It Said. Under the question ‘What did the guidance say on the day?’ stands an entry of the record, with the old figure struck out and the new one underlined.',
};

export type Link = (address: string) => string;

/** Addresses as seen from one page. */
export const linker = (meta: Pick<PageMeta, 'address' | 'anyDepth'>): Link =>
  meta.anyDepth ? (address) => new URL(address, SITE_URL).pathname : (address) => relative(meta.address, address);

export function renderPage(frame: Frame, meta: PageMeta, main: Html): string {
  const to = linker(meta);
  const name = meta.address === '' ? `What It Said: ${meta.title}` : `${meta.title} | What It Said`;
  const navigation = SECTIONS.map(
    ([id, label, address]) => html`<li><a href="${to(address)}"${meta.section === id ? html` aria-current="${meta.address === address ? 'page' : 'true'}"` : nothing}>${label}</a></li>`,
  );
  return html`<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<title>${name}</title>
<meta name="description" content="${meta.description}">
${meta.hideFromSearch ? html`<meta name="robots" content="noindex">\n` : nothing}${meta.anyDepth ? nothing : html`<link rel="canonical" href="${absolute(meta.address)}">\n`}<meta name="color-scheme" content="light dark">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta property="og:title" content="${meta.address === '' ? name : meta.title}">
<meta property="og:description" content="${meta.description}">
<meta property="og:site_name" content="What It Said">
<meta property="og:type" content="website">
<meta property="og:image" content="${absolute(SOCIAL_IMAGE.address)}">
<meta property="og:image:width" content="${SOCIAL_IMAGE.width}">
<meta property="og:image:height" content="${SOCIAL_IMAGE.height}">
<meta property="og:image:alt" content="${SOCIAL_IMAGE.alt}">
<meta name="twitter:card" content="summary_large_image">
<script src="${to(frame.assets.theme)}"></script>
<link rel="icon" href="${to('assets/icon.svg')}" type="image/svg+xml">
<link rel="stylesheet" href="${to(frame.assets.styles)}">
${meta.feed ? html`<link rel="alternate" type="application/atom+xml" href="${to(meta.feed.address)}" title="${meta.feed.title}">\n` : nothing}<script src="${to(frame.assets.script)}" type="module"></script>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="masthead">
<p class="wordmark"><a href="${to('')}">What It Said</a></p>
<p class="standing">Unofficial and independent. Not a government website.</p>
<nav aria-label="Main"><ul>${navigation}</ul></nav>
<button type="button" class="theme-switch" hidden></button>
</header>
<div class="stale" data-checked="${frame.lastCheck}" role="status" hidden></div>
<main id="main" tabindex="-1">
${main}
</main>
<footer>
${meta.quotes ? html`<p>Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>. Dates, labels and summaries by Pablo Bernabeu, under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>\n` : nothing}<p>What It Said is a record and not certified evidence. It is not connected with GOV.UK or any public body. Last successful check: <time datetime="${frame.lastCheck}">${longDate(frame.lastCheck)}</time>.</p>
<p>Developed by <a href="https://pablobernabeu.github.io">Pablo Bernabeu</a>. <a href="${REPOSITORY}">Source and data on GitHub</a>.</p>
</footer>
</body>
</html>
`.markup;
}
