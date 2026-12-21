/**
 * What the pages gain with scripts: the theme switch, the notice about old
 * checks, the search, the date finder and the copy button. Everything else
 * works without them.
 */

import { longDate } from './dates.ts';
import { answerFor } from './finder-answer.ts';
import type { Piece } from './finder-answer.ts';
import type { Span } from './finder.ts';
import { search } from './find-page.ts';
import type { Result, SearchIndex } from './find-page.ts';

const DAY = 86_400_000;
/** The record is checked every morning, so three days without a check are no accident. */
const STALE_AFTER_DAYS = 3;
const MOST_RESULTS = 12;

function link(text: string, href: string): HTMLAnchorElement {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.textContent = text;
  return anchor;
}

function paragraph(...parts: (string | Node)[]): HTMLParagraphElement {
  const element = document.createElement('p');
  element.append(...parts);
  return element;
}

/**
 * site/theme.js has set the theme before the page was painted, and follows the
 * system until somebody chooses. The choice goes to the session storage that
 * site/theme.js reads, so it holds in this tab alone.
 */
function startThemeSwitch(): void {
  const button = document.querySelector<HTMLButtonElement>('.theme-switch');
  const root = document.documentElement;
  if (!button) return;
  const isDark = (): boolean => root.dataset['theme'] === 'dark';
  const label = (): void => {
    button.textContent = isDark() ? 'Light theme' : 'Dark theme';
  };
  button.addEventListener('click', () => {
    root.dataset['theme'] = isDark() ? 'light' : 'dark';
    try {
      sessionStorage.setItem('what-it-said-theme', root.dataset['theme']);
    } catch {
      // Where storage is blocked, the choice holds for this page.
    }
  });
  new MutationObserver(label).observe(root, { attributeFilter: ['data-theme'] });
  label();
  button.hidden = false;
}

function warnWhenStale(): void {
  const notice = document.querySelector<HTMLElement>('.stale');
  const checked = notice?.dataset['checked'];
  if (!notice || !checked) return;
  const age = (Date.now() - Date.parse(checked)) / DAY;
  if (age <= STALE_AFTER_DAYS) return;
  notice.hidden = false;
  notice.append(paragraph(`The last successful check was on ${longDate(checked)}, ${Math.floor(age)} days ago. Changes made since then are not on record yet.`));
}

// Search ---------------------------------------------------------------------

function tally(results: Result[], query: string): string {
  if (query === '') return '';
  if (results.length === 0) return 'No page on record fits. Try one word of its title.';
  if (results.length === 1) return '1 result';
  return results.length > MOST_RESULTS ? `${results.length} results, of which ${MOST_RESULTS} are shown` : `${results.length} results`;
}

function startSearch(): void {
  const form = document.querySelector<HTMLFormElement>('.search');
  if (!form) return;
  const field = form.querySelector('input')!;
  const found = form.querySelector<HTMLElement>('.found')!;
  const list = form.querySelector<HTMLElement>('.results')!;
  const root = form.dataset['root']!;
  let index: Promise<SearchIndex> | undefined;
  let newest = 0;

  const entry = ({ title, address, note }: Result): HTMLLIElement => {
    const item = document.createElement('li');
    const aside = document.createElement('span');
    aside.textContent = note;
    item.append(link(title, root + address), ' ', aside);
    return item;
  };

  const show = async (): Promise<Result[]> => {
    const mine = ++newest;
    const query = field.value.trim();
    let results: Result[] = [];
    try {
      index ??= fetch(form.dataset['index']!).then((response) => response.json() as Promise<SearchIndex>);
      if (query !== '') results = search(await index, query);
    } catch {
      index = undefined;
      found.textContent = 'The list of pages could not be loaded. Please use the list of all pages by topic.';
      return [];
    }
    // A slower answer to an earlier query must not replace this one.
    if (mine !== newest) return results;
    list.replaceChildren(...results.slice(0, MOST_RESULTS).map(entry));
    found.textContent = tally(results, query);
    return results;
  };

  field.addEventListener('input', () => void show());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void show().then((results) => {
      if (results.length === 1) location.href = root + results[0]!.address;
      else list.querySelector('a')?.focus();
    });
  });
  form.hidden = false;
  // Browsers put a typed query back when somebody returns to the page.
  if (field.value !== '') void show();
}

// The wording on a day -------------------------------------------------------

function startFinder(): void {
  const form = document.querySelector<HTMLFormElement>('.finder');
  if (!form) return;
  const field = form.querySelector('input')!;
  const answer = form.querySelector<HTMLElement>('.answer')!;
  const places = answer.dataset as { archive: string; live: string };
  const table = document.querySelector<HTMLElement>('.wordings')!;
  const rows = [...table.querySelectorAll<HTMLElement>('tbody tr')].reverse();
  const spans = rows.map(({ dataset }): Span => ({ seen: dataset['seen']!, confirmed: dataset['confirmed']!, daily: dataset['daily'] === 'yes', text: dataset['text']! }));
  const missed = table.dataset['missed']?.split(' ');
  const render = (piece: Piece): string | Node => {
    if (typeof piece === 'string') return piece;
    return link(piece.text, 'span' in piece ? rows[piece.span]!.dataset['address']! : places[piece.place]);
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (/^\d{4}-\d{2}-\d{2}$/.test(field.value)) answer.replaceChildren(paragraph(...answerFor(spans, field.value, missed).map(render)));
  });
  form.hidden = false;
}

// Citation -------------------------------------------------------------------

function startCopying(): void {
  const button = document.querySelector<HTMLButtonElement>('.copier');
  const citation = button && document.getElementById(button.dataset['copies']!);
  if (!button || !citation) return;
  const today = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  citation.querySelector('.opened')!.textContent = ` (opened on ${today})`;
  document.querySelector('.copy-hint')?.remove();
  // Missing on pages that are not served securely.
  if (!navigator.clipboard) return;
  const label = button.textContent;
  button.addEventListener('click', () => {
    void navigator.clipboard.writeText(citation.textContent ?? '').then(() => {
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = label), 2000);
    });
  });
  button.hidden = false;
}

/** A folded passage would be missing from the printed page. */
function unfoldForPrint(): void {
  const folded = (): NodeListOf<HTMLDetailsElement> => document.querySelectorAll('details.rest:not([open])');
  addEventListener('beforeprint', () => {
    for (const details of folded()) {
      details.dataset['printed'] = '';
      details.open = true;
    }
  });
  addEventListener('afterprint', () => {
    for (const details of document.querySelectorAll<HTMLDetailsElement>('details[data-printed]')) {
      delete details.dataset['printed'];
      details.open = false;
    }
  });
}

/** A table wider than the screen scrolls, and the keyboard has to reach it. */
function reachWideTables(): void {
  for (const box of document.querySelectorAll<HTMLElement>('.scroll')) {
    if (box.scrollWidth <= box.clientWidth) continue;
    box.tabIndex = 0;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Table, scrolls sideways');
  }
}

startThemeSwitch();
warnWhenStale();
startSearch();
startFinder();
startCopying();
unfoldForPrint();
reachWideTables();
