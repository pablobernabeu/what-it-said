/**
 * Writes a page on which one person can read the third label sample blind:
 * the 100 passages one at a time, before and after, with the question that the
 * model reader answered and the eight labels with their meanings, and nothing
 * that the rules or the reader said about any passage.
 *
 *   node scripts/blind-check.ts     writes .cache/blind-check/index.html
 *
 * The page is one file that needs no network. It keeps the answers in the
 * browser and downloads them as JSON, which `scripts/blind-score.ts` scores.
 * Passages are known on the page only by a short hash of their id, and their
 * order is shuffled with a fixed seed, so it is the same for everybody.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { html } from '../src/site/html.ts';
import type { Html } from '../src/site/html.ts';
import { readSample, SAMPLE_FILE } from '../src/site/label-check.ts';
import type { CheckedPassage, LabelSample } from '../src/site/label-check.ts';
import { LABEL_MEANINGS, LABEL_NAMES } from '../src/site/words.ts';
import { PROJECT_DIR } from '../src/store.ts';
import type { TextBlock, WordDiff } from '../src/types.ts';
import { LABEL_ORDER } from './blind-check-client.ts';
import type { BlindItem, Payload, Piece } from './blind-check-client.ts';

/** The day on which the page was first written, as the seed of its order. */
export const ORDER_SEED = 20261219;

/** The question that the model reader answered for each passage, as the sample states it. */
export const QUESTION = 'Does the change of this passage alter what somebody must do, pay or receive, or by when?';

export const PAGE_FILE = join(PROJECT_DIR, '.cache', 'blind-check', 'index.html');

const CLIENT_FILE = fileURLToPath(new URL('./blind-check-client.ts', import.meta.url));
const FONTS_DIR = join(PROJECT_DIR, 'site', 'fonts');

const hash = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The name of a passage on the page and in the answers. It says nothing about the passage. */
export const passageKey = (id: string): string => hash(id).slice(0, 12);

/** Ties the answers to the sample they were given for. */
export const sampleFingerprint = (sample: LabelSample): string => hash(sample.passages.map((passage) => passage.id).join('\n')).slice(0, 16);

/** The generator with which the sample itself was drawn (mulberry32). */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The words of one side, with the removed (before) or the added (after) words marked. */
function pieces(diff: WordDiff[], mark: 'removed' | 'added'): Piece[] {
  const other = mark === 'removed' ? 'added' : 'removed';
  const out: Piece[] = [];
  for (const { op, text } of diff) {
    if (op === other) continue;
    const last = out.at(-1);
    if (op === 'same' && last && !last.marked) last.text += text;
    else out.push(op === mark ? { text, marked: true } : { text });
  }
  return out;
}

const hrefs = (block: TextBlock | undefined): string[] => (block?.links ?? []).map((link) => link.href.replace(/^https:\/\/www\.gov\.uk(?=\/)/, ''));

/**
 * What the page shows of a passage. Each field is copied by name, so that a
 * field added to the sample later reaches the page only when it is named here.
 */
export function blindItem(passage: CheckedPassage): BlindItem {
  const { id, op, context, contextBefore, lead, leadBefore, along, elsewhere, before, after, diff } = passage;
  const block = after ?? before;
  if (!block) throw new Error(`The passage ${id} has no wording.`);
  const [linksBefore, linksAfter] = [hrefs(before), hrefs(after)];
  return {
    key: passageKey(id),
    page: id.split('@')[0]!,
    op,
    kind: block.kind,
    context: [...context],
    ...(contextBefore ? { contextBefore: [...contextBefore] } : {}),
    ...(lead !== undefined ? { lead } : {}),
    ...(leadBefore !== undefined ? { leadBefore } : {}),
    ...(along !== undefined ? { along } : {}),
    ...(elsewhere ? { elsewhere: true as const } : {}),
    ...(before ? { before: pieces(diff, 'removed') } : {}),
    ...(after ? { after: pieces(diff, 'added') } : {}),
    ...(linksBefore.join(' ') !== linksAfter.join(' ') ? { links: { before: linksBefore, after: linksAfter } } : {}),
  };
}

/** The passages in the order of the page, shuffled with a fixed seed. */
export function blindItems(sample: LabelSample, seed = ORDER_SEED): BlindItem[] {
  const items = sample.passages.map(blindItem);
  if (new Set(items.map((item) => item.key)).size !== items.length) throw new Error('Two passages of the sample have the same key.');
  const random = generator(seed);
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** The site's typefaces, embedded so that the page needs nothing beside it. Without them the system's own fonts are used. */
function fontFaces(): string {
  const faces: [family: string, weight: string, file: string][] = [
    ['Spectral', '400', 'spectral-latin-400-normal.woff2'],
    ['Spectral', '600', 'spectral-latin-600-normal.woff2'],
    ['Inter', '100 900', 'inter-latin-wght-normal.woff2'],
    ['JetBrains Mono', '400', 'jetbrains-mono-latin-400-normal.woff2'],
  ];
  return faces
    .filter(([, , file]) => existsSync(join(FONTS_DIR, file)))
    .map(([family, weight, file]) => {
      const data = readFileSync(join(FONTS_DIR, file)).toString('base64');
      return `@font-face { font-family: '${family}'; font-weight: ${weight}; font-display: swap; src: url(data:font/woff2;base64,${data}) format('woff2'); }`;
    })
    .join('\n');
}

async function clientScript(): Promise<string> {
  const result = await build({ entryPoints: [CLIENT_FILE], bundle: true, format: 'iife', target: 'es2020', charset: 'utf8', legalComments: 'none', write: false });
  const code = result.outputFiles[0]!.text;
  if (/<\/script|<!--/i.test(code)) throw new Error('The script of the page would end its own element.');
  return code;
}

const STYLES = `
:root {
  color-scheme: light dark;
  --paper: #fbfaf6; --sheet: #f3f0e6; --ink: #0e2233; --soft: #475869; --line: #d5cfbe;
  --link: #0f6e6e; --amber: #e8a33d; --gone: #6f4514; --gone-line: #b9741a; --come-ground: #dcecea;
  --serif: Spectral, Georgia, 'Times New Roman', serif;
  --sans: Inter, system-ui, 'Segoe UI', Roboto, sans-serif;
  --mono: 'JetBrains Mono', ui-monospace, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #0b1b29; --sheet: #12283a; --ink: #ece8dc; --soft: #a9b7c2; --line: #2b4357;
    --link: #5bc7c7; --amber: #f2b860; --gone: #f2c27e; --gone-line: #e8a33d; --come-ground: #123d45;
  }
}
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 400 1.0625rem/1.6 var(--sans); }
header, main, footer { max-width: 60rem; margin-inline: auto; padding-inline: clamp(1rem, 4vw, 2.5rem); }
header { padding-block: 1.4rem 0.8rem; border-bottom: 4px double var(--ink); }
.wordmark { margin: 0; font: 600 1.6rem/1.1 var(--serif); }
.standing { margin: 0.2rem 0 0; color: var(--soft); font-size: 0.92rem; }
main { padding-block: 1.6rem 2rem; }
h1, h2, h3 { font-family: var(--serif); font-weight: 600; line-height: 1.2; margin: 1.6rem 0 0.5rem; }
h1 { font-size: 2.1rem; margin-top: 0.4rem; }
h2 { font-size: 1.45rem; }
h3 { font-size: 1.05rem; font-family: var(--sans); margin: 0 0 0.3rem; color: var(--soft); text-transform: uppercase; letter-spacing: 0.06em; }
p { margin: 0.5rem 0; }
[hidden] { display: none !important; }
.hidden { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
:focus-visible { outline: 3px solid var(--amber); outline-offset: 3px; box-shadow: 0 0 0 3px var(--ink); border-radius: 2px; }
h1:focus, h2:focus { outline: none; box-shadow: none; }
.question { font: 500 1.2rem/1.45 var(--serif); }
dl.meanings { display: grid; grid-template-columns: max-content 1fr; gap: 0.3rem 1rem; margin: 0.6rem 0; }
dl.meanings dt { font-weight: 600; }
dl.meanings dd { margin: 0; }
kbd { display: inline-block; min-width: 1.6em; padding: 0 0.3em; border: 1px solid var(--soft); border-bottom-width: 2px; border-radius: 4px; font: 400 0.82em/1.5 var(--mono); text-align: center; }
button { font: inherit; color: var(--ink); background: var(--paper); border: 1px solid var(--soft); border-radius: 6px; padding: 0.45rem 0.85rem; cursor: pointer; }
button:hover { background: var(--sheet); border-color: var(--ink); }
button[aria-pressed='true'], button.chosen { background: var(--come-ground); border-color: var(--link); box-shadow: inset 0 0 0 1px var(--link); font-weight: 600; }
button[aria-disabled='true'] { opacity: 0.45; cursor: default; }
button.primary { background: var(--ink); color: var(--paper); border-color: var(--ink); font-weight: 600; padding-inline: 1.4rem; }
fieldset { border: 1px solid var(--line); border-radius: 6px; margin: 1rem 0; padding: 0.6rem 1rem 0.9rem; }
legend { font-weight: 600; padding-inline: 0.3rem; }
fieldset label { display: block; margin: 0.35rem 0; }
.warning { padding: 0.6rem 1rem; border: 1px solid var(--gone-line); border-left-width: 6px; background: var(--sheet); }
.topline { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.4rem 1rem; }
.topline h2 { margin: 0; }
progress { width: min(18rem, 100%); height: 0.6rem; accent-color: var(--link); }
.what { color: var(--soft); }
.path { font-family: var(--mono); font-size: 0.9em; overflow-wrap: anywhere; }
.where p { margin: 0.2rem 0; }
.where .label { color: var(--soft); }
.wordings { display: grid; gap: 1rem; margin: 1rem 0; }
@media (min-width: 48rem) { .wordings { grid-template-columns: 1fr 1fr; } }
.wordings section { padding: 0.8rem 1rem; background: var(--sheet); border: 1px solid var(--line); border-radius: 6px; }
.said { margin: 0; font: 400 1.12rem/1.55 var(--serif); }
.said.kind-heading, .said.kind-part { font-weight: 600; font-size: 1.25rem; }
.none { margin: 0; color: var(--soft); font-style: italic; }
del, ins { -webkit-box-decoration-break: clone; box-decoration-break: clone; }
del { color: var(--gone); text-decoration: line-through; text-decoration-color: var(--gone-line); }
ins { background: var(--come-ground); text-decoration: underline; text-decoration-color: var(--link); text-decoration-thickness: 2px; text-underline-offset: 0.2em; padding: 0.02em 0.14em; }
.links { font-size: 0.92rem; color: var(--soft); overflow-wrap: anywhere; }
.label-buttons { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.answer { margin: 1.2rem 0 0.6rem; padding-top: 0.8rem; border-top: 1px solid var(--line); }
.row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 0.6rem 0; }
.row.steps { justify-content: space-between; }
#status { min-height: 1.6em; color: var(--soft); }
footer { display: flex; flex-wrap: wrap; gap: 0.6rem 1rem; align-items: center; padding-block: 1rem 2.4rem; border-top: 1px solid var(--line); }
footer p { margin: 0 auto 0 0; color: var(--soft); }
details { margin-top: 1.2rem; }
summary { cursor: pointer; font-weight: 600; }
`;

/** The labels with their meanings, as the methods page gives them. */
const meanings = (): Html => html`<dl class="meanings">${LABEL_ORDER.map((label, index) => html`<dt><kbd>${index + 1}</kbd> ${LABEL_NAMES[label]}</dt><dd>${LABEL_MEANINGS[label]}</dd>`)}</dl>`;

/** The whole page. It is built from the passages' words and places alone, so it stays the same whatever labels the sample holds. */
export async function blindPage(sample: LabelSample, { fonts = true }: { fonts?: boolean } = {}): Promise<string> {
  const items = blindItems(sample);
  const payload: Payload = { sample: sampleFingerprint(sample), order: ORDER_SEED, items };
  // A '<' in the data could close the element early.
  const data = JSON.stringify(payload).replaceAll('<', '\\u003c');
  const total = items.length;
  const body = html`
<header>
<p class="wordmark">What It Said</p>
<p class="standing">Blind check of the label sample. Private: for the person who checks, not for publication.</p>
</header>
<main>
<section id="intro" aria-labelledby="intro-title">
<h1 id="intro-title" tabindex="-1">Read ${total} passages blind</h1>
<p>Each of the ${total} passages below changed on a GOV.UK page. You see them one at a time, in an order that is the same for everybody, with the wording before and after. Nothing on this page says what the rules of What It Said or the language model that read the sample made of any passage. Please answer from the passage alone, and do not look at the sample file, the methods page, <code>docs/LABELS.md</code> or the site's own pages for these GOV.UK pages until you have finished, since the site shows the labels of every change.</p>
<h2>The question</h2>
<p>For each passage, answer the question that the model reader answered:</p>
<p class="question">${QUESTION}</p>
<h2>The labels</h2>
<p>If you also give labels, choose every one that fits the change, and at least one. These are the eight labels and their meanings on the methods page:</p>
${meanings()}
<h2>What each passage shows</h2>
<p>The page path, whether the passage was added, removed, edited or moved, and what kind of passage it is. Then the headings above it, the sentence that introduces it if it is a list item, and where it stood before if its place changed. Removed words are struck through and added words underlined. Where the links changed, their addresses are listed.</p>
<h2>Keys</h2>
<dl class="meanings">
<dt><kbd>Y</kbd> or <kbd>N</kbd></dt><dd>Answer yes or no, and go on to the next passage.</dd>
<dt><kbd>1</kbd> to <kbd>8</kbd></dt><dd>Choose a label or take it back, before the answer.</dd>
<dt><kbd>U</kbd></dt><dd>Mark that you are unsure. The answer still counts, and the passage is listed afterwards.</dd>
<dt><kbd>S</kbd></dt><dd>Mark that you have seen this passage with a verdict before. The figures are then also given without it.</dd>
<dt><kbd>←</kbd> or <kbd>Backspace</kbd></dt><dd>Go back one passage to change an answer.</dd>
<dt><kbd>→</kbd></dt><dd>Go forward again, as far as the first passage without an answer.</dd>
</dl>
<p>Every key has a button too, which <kbd>Tab</kbd> reaches.</p>
<fieldset>
<legend>How you will answer</legend>
<label><input type="radio" name="mode" value="question" checked> The question only (about half an hour)</label>
<label><input type="radio" name="mode" value="labels"> The question and the labels (about an hour)</label>
</fieldset>
<p id="resume" hidden></p>
<p><button id="start" type="button" class="primary">Start</button></p>
<p id="no-storage" class="warning" hidden>This browser does not keep the answers if the page is closed. Please download them before you close it.</p>
<p>Your answers stay in this browser until you download them. The page sends nothing anywhere.</p>
</section>

<section id="check" aria-labelledby="position" hidden>
<div class="topline"><h2 id="position" tabindex="-1">Passage 1 of ${total}</h2><progress id="progress" max="${total}" value="0" aria-label="Passages answered">0 of ${total}</progress></div>
<p class="what"><span id="what"></span> on <span id="page" class="path"></span></p>
<div class="where">
<p><span class="label">Under:</span> <span id="place"></span></p>
<p id="lead" hidden></p>
<p id="place-before" hidden></p>
<p id="along" hidden></p>
<p id="elsewhere" hidden></p>
</div>
<div class="wordings">
<section aria-labelledby="before-title"><h3 id="before-title">Before</h3><div id="before"></div></section>
<section aria-labelledby="after-title"><h3 id="after-title">After</h3><div id="after"></div></section>
</div>
<p id="links" class="links" hidden></p>
<fieldset id="labels" hidden>
<legend>Labels: keys 1 to 8, at least one</legend>
<div class="label-buttons">${LABEL_ORDER.map((label, index) => html`<button type="button" data-label="${label}" aria-pressed="false" title="${LABEL_MEANINGS[label]}"><kbd>${index + 1}</kbd> ${LABEL_NAMES[label]}</button>`)}</div>
</fieldset>
<div class="answer" role="group" aria-labelledby="question-text">
<p id="question-text" class="question">${QUESTION}</p>
<div class="row">
<button id="yes" type="button"><kbd>Y</kbd> Yes</button>
<button id="no" type="button"><kbd>N</kbd> No</button>
<span id="given" hidden></span>
</div>
<div class="row">
<button id="unsure" type="button" aria-pressed="false"><kbd>U</kbd> Unsure</button>
<button id="seen" type="button" aria-pressed="false"><kbd>S</kbd> Seen before</button>
</div>
</div>
<div class="row steps">
<button id="back" type="button" aria-disabled="true"><kbd>←</kbd> Back</button>
<button id="forward" type="button" aria-disabled="true">Forward <kbd>→</kbd></button>
</div>
<p id="status" role="status" aria-live="polite"></p>
<details>
<summary>The question and the labels</summary>
<p class="question">${QUESTION}</p>
${meanings()}
</details>
</section>

<section id="end" aria-labelledby="end-title" hidden>
<h2 id="end-title" tabindex="-1">All ${total} passages are answered</h2>
<p>Thank you. Please download the answers and keep the file: <code>node scripts/blind-score.ts</code> compares them with the rules and with the model reader. The browser keeps them too, until you start again.</p>
<div class="row">
<button id="download-end" type="button" class="primary">Download the answers</button>
<button id="review" type="button"><kbd>←</kbd> Back to the last passage</button>
</div>
</section>
</main>
<footer>
<p id="count">No answers yet.</p>
<button id="download" type="button">Download the answers</button>
<button id="restart" type="button">Start again</button>
</footer>`;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>Blind check of the label sample · What It Said</title>
<style>
/* Spectral, Inter and JetBrains Mono are under the SIL Open Font License 1.1, as site/fonts says. */
${fonts ? fontFaces() : ''}
${STYLES}</style>
</head>
<body>${body}
<script type="application/json" id="data">${data}</script>
<script>
${await clientScript()}</script>
</body>
</html>
`;
}

if (import.meta.main) {
  const sample = readSample();
  if (!sample) throw new Error(`There is no sample with a named reader in ${SAMPLE_FILE}.`);
  const page = await blindPage(sample);
  mkdirSync(dirname(PAGE_FILE), { recursive: true });
  writeFileSync(PAGE_FILE, page);
  console.log(`Wrote ${relative(PROJECT_DIR, PAGE_FILE)} with ${sample.passages.length} passages (${Math.round(Buffer.byteLength(page) / 1024)} kB). Open it in a browser. It needs no network.`);
}
