/**
 * The script of the page for the blind check of the label sample, which
 * `scripts/blind-check.ts` bundles into the page. It shows one passage at a
 * time, takes one key press for each answer and keeps the answers in the
 * browser until they are downloaded. Nothing leaves the page.
 *
 * The parts that do not touch the page are exported, so that the tests can run
 * them without a browser.
 */

import type { ChangeLabel, TextBlockKind } from '../src/types.ts';

/** The order of the label buttons and of the keys 1 to 8, as on the methods page. */
export const LABEL_ORDER: ChangeLabel[] = ['amount', 'date', 'obligation', 'condition', 'negation', 'contact', 'link', 'wording'];

export const FORMAT = 'what-it-said-blind-check';

/** Words of one wording, marked where they were removed (before) or added (after). */
export interface Piece {
  text: string;
  marked?: true;
}

/** One passage as the page shows it: its words and its place, and nothing that the rules or the reader said about it. */
export interface BlindItem {
  /** The first 12 hexadecimal digits of the SHA-256 of the passage's id in the sample. */
  key: string;
  /** Path of the GOV.UK page: '/universal-credit'. */
  page: string;
  op: 'added' | 'removed' | 'changed' | 'moved';
  kind: TextBlockKind;
  context: string[];
  contextBefore?: string[];
  lead?: string;
  leadBefore?: string;
  along?: number;
  elsewhere?: true;
  before?: Piece[];
  after?: Piece[];
  /** Addresses of the links on each side, given only where they differ, as the reader saw them. */
  links?: { before: string[]; after: string[] };
}

export interface Payload {
  /** Fingerprint of the sample, so that answers cannot be scored against another one. */
  sample: string;
  /** Seed of the order in which the passages are shown. */
  order: number;
  items: BlindItem[];
}

/** Whether the person answers the question alone or also gives the labels. */
export type Mode = 'question' | 'labels';

export interface Answer {
  important?: boolean;
  labels: ChangeLabel[];
  unsure: boolean;
  /** The person had seen this passage with a verdict before, for instance in docs/LABELS.md. */
  seen: boolean;
  /** When the question was answered. */
  at?: string;
}

export interface State {
  sample: string;
  mode?: Mode;
  started?: string;
  /** Index of the passage on screen. The number of passages stands for the end. */
  position: number;
  answers: Record<string, Answer>;
}

export interface GivenAnswer {
  /** Place in the order of the page, from 1. */
  position: number;
  key: string;
  important: boolean;
  labels?: ChangeLabel[];
  unsure: boolean;
  seen: boolean;
  at: string;
}

/** The file that the person downloads and `scripts/blind-score.ts` reads. */
export interface AnswerFile {
  format: typeof FORMAT;
  version: 1;
  sample: string;
  order: number;
  mode: Mode;
  started: string;
  saved: string;
  answers: GivenAnswer[];
}

export interface Step {
  state: State;
  /** Why the step was refused, in words for the person. */
  problem?: string;
}

const NEED_LABEL = 'Please choose at least one label first.';

export const freshState = (sample: string): State => ({ sample, position: 0, answers: {} });

export const answerAt = (state: State, key: string): Answer => state.answers[key] ?? { labels: [], unsure: false, seen: false };

export const isAnswered = (state: State, key: string): boolean => typeof state.answers[key]?.important === 'boolean';

export const answeredCount = (items: BlindItem[], state: State): number => items.filter((item) => isAnswered(state, item.key)).length;

/** Index of the first passage without an answer, or the number of passages when all are answered. */
export function firstOpen(items: BlindItem[], state: State): number {
  const index = items.findIndex((item) => !isAnswered(state, item.key));
  return index === -1 ? items.length : index;
}

const edited = (state: State, key: string, edit: (answer: Answer) => Answer): State => ({
  ...state,
  answers: { ...state.answers, [key]: edit(answerAt(state, key)) },
});

/** The mode is chosen once. It can change only while nothing has been answered. */
export function begin(items: BlindItem[], state: State, mode: Mode, now: string): State {
  if (state.mode && answeredCount(items, state) > 0) return state;
  return { ...state, mode, started: state.started ?? now };
}

/** Every passage has at least one label, so with labels the question waits until one is chosen. */
const lacksLabel = (items: BlindItem[], state: State): boolean => {
  const item = items[state.position];
  return state.mode === 'labels' && item !== undefined && answerAt(state, item.key).labels.length === 0;
};

/** Records the answer to the question and moves on to the next passage. */
export function answer(items: BlindItem[], state: State, important: boolean, now: string): Step {
  const item = items[state.position];
  if (!item || !state.mode) return { state };
  if (lacksLabel(items, state)) return { state, problem: NEED_LABEL };
  const given = edited(state, item.key, (before) => ({ ...before, important, at: now }));
  return { state: { ...given, position: state.position + 1 } };
}

export function toggleLabel(items: BlindItem[], state: State, label: ChangeLabel): State {
  const item = items[state.position];
  if (!item || state.mode !== 'labels') return state;
  return edited(state, item.key, (given) => ({
    ...given,
    labels: given.labels.includes(label) ? given.labels.filter((other) => other !== label) : LABEL_ORDER.filter((other) => other === label || given.labels.includes(other)),
  }));
}

export function toggleFlag(items: BlindItem[], state: State, flag: 'unsure' | 'seen'): State {
  const item = items[state.position];
  if (!item) return state;
  return edited(state, item.key, (given) => ({ ...given, [flag]: !given[flag] }));
}

/** Back one passage, or forward as far as the first passage without an answer, so that the order stays the same for everybody. */
export function step(items: BlindItem[], state: State, by: -1 | 1): Step {
  const item = items[state.position];
  if (item && isAnswered(state, item.key) && lacksLabel(items, state)) return { state, problem: NEED_LABEL };
  const position = by < 0 ? Math.max(0, Math.min(state.position, items.length) - 1) : Math.min(firstOpen(items, state), state.position + 1);
  return { state: position === state.position ? state : { ...state, position } };
}

export function answerFile(items: BlindItem[], state: State, order: number, now: string): AnswerFile | undefined {
  const { mode } = state;
  if (!mode) return undefined;
  const answers = items.flatMap((item, index): GivenAnswer[] => {
    const given = state.answers[item.key];
    if (typeof given?.important !== 'boolean') return [];
    return [{
      position: index + 1,
      key: item.key,
      important: given.important,
      ...(mode === 'labels' ? { labels: given.labels } : {}),
      unsure: given.unsure,
      seen: given.seen,
      at: given.at ?? now,
    }];
  });
  return { format: FORMAT, version: 1, sample: state.sample, order, mode, started: state.started ?? now, saved: now, answers };
}

/**
 * An answer given with labels that has none left, as when every label of an
 * answered passage is taken back. The scorer refuses a file that holds one.
 */
export const unlabelled = (file: AnswerFile): GivenAnswer | undefined => (file.mode === 'labels' ? file.answers.find((given) => (given.labels ?? []).length === 0) : undefined);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What the browser kept, if it belongs to this sample. Anything else starts afresh. */
export function restore(kept: string | null, sample: string, items: BlindItem[]): State {
  let raw: unknown;
  try {
    raw = kept === null ? undefined : JSON.parse(kept);
  } catch {
    raw = undefined;
  }
  if (!isObject(raw) || raw['sample'] !== sample || !isObject(raw['answers'])) return freshState(sample);
  const keys = new Set(items.map((item) => item.key));
  const answers: Record<string, Answer> = {};
  for (const [key, value] of Object.entries(raw['answers'])) {
    if (!keys.has(key) || !isObject(value)) continue;
    const labels = Array.isArray(value['labels']) ? LABEL_ORDER.filter((label) => (value['labels'] as unknown[]).includes(label)) : [];
    answers[key] = {
      ...(typeof value['important'] === 'boolean' ? { important: value['important'] } : {}),
      labels,
      unsure: value['unsure'] === true,
      seen: value['seen'] === true,
      ...(typeof value['at'] === 'string' ? { at: value['at'] } : {}),
    };
  }
  const mode = raw['mode'] === 'question' || raw['mode'] === 'labels' ? raw['mode'] : undefined;
  const state: State = {
    sample,
    ...(mode ? { mode } : {}),
    ...(typeof raw['started'] === 'string' ? { started: raw['started'] } : {}),
    position: 0,
    answers,
  };
  const position = typeof raw['position'] === 'number' && Number.isInteger(raw['position']) ? raw['position'] : 0;
  return { ...state, position: Math.max(0, Math.min(position, firstOpen(items, state))) };
}

// The page --------------------------------------------------------------------

const OPS: Record<BlindItem['op'], string> = { added: 'Added', removed: 'Removed', changed: 'Edited', moved: 'Moved' };

const KINDS: Record<TextBlockKind, string> = {
  part: 'part title',
  heading: 'heading',
  paragraph: 'paragraph',
  'list-item': 'list item',
  'table-row': 'table row',
  callout: 'callout',
};

const quoted = (text: string): string => `‘${text}’`;
const place = (headings: string[]): string => (headings.length > 0 ? headings.join(' › ') : 'no heading');

function element<T extends HTMLElement>(doc: Document, id: string): T {
  const found = doc.getElementById(id);
  if (!found) throw new Error(`The page has no element #${id}.`);
  return found as T;
}

/** Runs the page. Called at the end of this file when it runs in a browser. */
export function start(doc: Document): void {
  const payload = JSON.parse(element(doc, 'data').textContent ?? '') as Payload;
  const { items } = payload;
  const storeKey = `${FORMAT}:${payload.sample}`;
  const storage = ((): Storage | undefined => {
    try {
      const local = doc.defaultView?.localStorage;
      local?.setItem(`${FORMAT}:probe`, '1');
      local?.removeItem(`${FORMAT}:probe`);
      return local;
    } catch {
      return undefined;
    }
  })();
  let state = restore(storage?.getItem(storeKey) ?? null, payload.sample, items);

  const get = <T extends HTMLElement = HTMLElement>(id: string): T => element<T>(doc, id);
  const intro = get('intro');
  const check = get('check');
  const end = get('end');
  const heading = get('position');
  const progress = get<HTMLProgressElement>('progress');
  const status = get('status');
  const labelButtons = [...doc.querySelectorAll<HTMLButtonElement>('button[data-label]')];
  const modeInputs = [...doc.querySelectorAll<HTMLInputElement>('input[name="mode"]')];
  const now = (): string => new Date().toISOString();

  const save = (): void => {
    try {
      storage?.setItem(storeKey, JSON.stringify(state));
    } catch {
      get('no-storage').hidden = false;
    }
  };

  const line = (target: HTMLElement, text: string | undefined): void => {
    target.textContent = text ?? '';
    target.hidden = text === undefined;
  };

  const hidden = (text: string): HTMLSpanElement => {
    const span = doc.createElement('span');
    span.className = 'hidden';
    span.textContent = text;
    return span;
  };

  /** Space around an edit stays outside the mark, where a line through it would look like a dash. */
  const words = (target: HTMLElement, kind: TextBlockKind, pieces: Piece[] | undefined, mark: 'removed' | 'added', none: string): void => {
    const paragraph = doc.createElement('p');
    if (!pieces) {
      paragraph.className = 'none';
      paragraph.textContent = none;
    } else {
      paragraph.className = `said kind-${kind}`;
      for (const piece of pieces) {
        const [, lead = '', inner = '', trail = ''] = /^(\s*)(.*?)(\s*)$/su.exec(piece.text) ?? [];
        if (!piece.marked || inner === '') {
          paragraph.append(piece.text);
          continue;
        }
        const marked = doc.createElement(mark === 'removed' ? 'del' : 'ins');
        marked.textContent = inner;
        paragraph.append(lead, hidden(`[${mark}: `), marked, hidden(']'), trail);
      }
    }
    target.replaceChildren(paragraph);
  };

  const view = (name: 'intro' | 'check' | 'end'): void => {
    intro.hidden = name !== 'intro';
    check.hidden = name !== 'check';
    end.hidden = name !== 'end';
  };

  const renderCount = (): void => {
    const count = answeredCount(items, state);
    get('count').textContent = count === 0 ? 'No answers yet.' : `${count} of ${items.length} passages answered${state.mode === 'labels' ? ', with labels' : ''}.`;
    progress.max = items.length;
    progress.value = count;
    progress.textContent = `${count} of ${items.length}`;
  };

  const renderIntro = (): void => {
    const count = answeredCount(items, state);
    const locked = state.mode !== undefined && count > 0;
    for (const input of modeInputs) {
      if (state.mode) input.checked = input.value === state.mode;
      input.disabled = locked;
    }
    line(get('resume'), count > 0 ? `You have answered ${count} of ${items.length}. This browser has kept your answers, and you carry on where you stopped.` : undefined);
    get('start').textContent = count > 0 ? 'Carry on' : 'Start';
    get('no-storage').hidden = storage !== undefined;
  };

  const renderPassage = (): void => {
    const item = items[state.position];
    if (!item) return;
    const given = answerAt(state, item.key);
    heading.textContent = `Passage ${state.position + 1} of ${items.length}`;
    get('what').textContent = `${OPS[item.op]} ${KINDS[item.kind]}`;
    get('page').textContent = `www.gov.uk${item.page}`;
    get('place').textContent = place(item.context);
    line(get('lead'), item.lead === undefined ? undefined : `In a list introduced by ${quoted(item.lead)}.`);
    line(
      get('place-before'),
      item.contextBefore === undefined && item.leadBefore === undefined
        ? undefined
        : `Before, it stood under: ${place(item.contextBefore ?? item.context)}${item.leadBefore === undefined ? '' : `, in a list introduced by ${quoted(item.leadBefore)}`}.`,
    );
    line(get('along'), item.along === undefined ? undefined : `${item.along} unaltered ${item.along === 1 ? 'passage' : 'passages'} below it moved with it.`);
    line(
      get('elsewhere'),
      !item.elsewhere
        ? undefined
        : item.op === 'added'
          ? 'The same words stood elsewhere in the earlier wording, so they are not new to the page.'
          : 'The same words still stand elsewhere in the later wording, so they have not gone from the page.',
    );
    words(get('before'), item.kind, item.before, 'removed', 'Not on the page before.');
    words(get('after'), item.kind, item.after, 'added', 'No longer on the page.');
    const addresses = (hrefs: string[]): string => (hrefs.length > 0 ? hrefs.join(', ') : 'none');
    line(get('links'), item.links ? `Links before: ${addresses(item.links.before)}. Links after: ${addresses(item.links.after)}.` : undefined);
    get('labels').hidden = state.mode !== 'labels';
    for (const button of labelButtons) button.setAttribute('aria-pressed', String(given.labels.includes(button.dataset['label'] as ChangeLabel)));
    line(get('given'), given.important === undefined ? undefined : `Your answer: ${given.important ? 'yes' : 'no'}.`);
    get('yes').classList.toggle('chosen', given.important === true);
    get('no').classList.toggle('chosen', given.important === false);
    get('unsure').setAttribute('aria-pressed', String(given.unsure));
    get('seen').setAttribute('aria-pressed', String(given.seen));
    get('back').setAttribute('aria-disabled', String(state.position === 0));
    get('forward').setAttribute('aria-disabled', String(state.position >= firstOpen(items, state)));
  };

  const render = (): void => {
    renderCount();
    if (state.mode === undefined) {
      renderIntro();
      view('intro');
    } else if (state.position >= items.length) {
      view('end');
    } else {
      renderPassage();
      view('check');
    }
  };

  const apply = (next: Step | State, message?: string): void => {
    const { state: after, problem } = 'state' in next ? next : { state: next, problem: undefined };
    const moved = after.position !== state.position;
    state = after;
    save();
    render();
    status.textContent = problem ?? message ?? '';
    if (moved) (state.position >= items.length ? get('end-title') : heading).focus({ preventScroll: true });
    if (moved) doc.defaultView?.scrollTo({ top: 0 });
  };

  const respond = (important: boolean): void => {
    const position = state.position;
    const result = answer(items, state, important, now());
    apply(result, result.problem ? undefined : `Passage ${position + 1}: ${important ? 'yes' : 'no'}.`);
  };

  const download = (): void => {
    const file = answerFile(items, state, payload.order, now());
    if (!file || file.answers.length === 0) {
      status.textContent = 'There are no answers to download yet.';
      return;
    }
    const lacking = unlabelled(file);
    if (lacking) {
      status.textContent = `Passage ${lacking.position} has an answer but no label. Please choose at least one label for it before you download.`;
      return;
    }
    const blob = new Blob([`${JSON.stringify(file, null, 1)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = `blind-check-answers-${file.saved.slice(0, 10)}.json`;
    doc.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = `Downloaded ${file.answers.length} answers.`;
  };

  get('start').addEventListener('click', () => {
    const chosen = modeInputs.find((input) => input.checked)?.value === 'labels' ? 'labels' : 'question';
    state = begin(items, state, chosen, now());
    save();
    render();
    (state.position >= items.length ? get('end-title') : heading).focus();
  });
  // The second click of a double click would answer the next passage unread.
  get('yes').addEventListener('click', (event) => {
    if (event.detail < 2) respond(true);
  });
  get('no').addEventListener('click', (event) => {
    if (event.detail < 2) respond(false);
  });
  for (const button of labelButtons) button.addEventListener('click', () => apply(toggleLabel(items, state, button.dataset['label'] as ChangeLabel)));
  get('unsure').addEventListener('click', () => apply(toggleFlag(items, state, 'unsure')));
  get('seen').addEventListener('click', () => apply(toggleFlag(items, state, 'seen')));
  get('back').addEventListener('click', () => apply(step(items, state, -1)));
  get('forward').addEventListener('click', () => apply(step(items, state, 1)));
  get('review').addEventListener('click', () => apply(step(items, state, -1)));
  get('download').addEventListener('click', download);
  get('download-end').addEventListener('click', download);
  get('restart').addEventListener('click', () => {
    const sure = doc.defaultView?.confirm('Start again and delete the answers that this browser keeps? Please download them first if you want to keep them.');
    if (!sure) return;
    state = freshState(payload.sample);
    save();
    render();
    get('intro-title').focus();
  });

  doc.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
    if (state.mode === undefined) return;
    const key = event.key.toLowerCase();
    // A key held down repeats. Only the steps back and forward may, so that a held key neither answers passages unread nor undoes its own mark.
    if (event.repeat && key !== 'arrowleft' && key !== 'arrowright' && key !== 'backspace') return;
    const atEnd = state.position >= items.length;
    // The code of the key, so that keyboards that need Shift for digits work too.
    const digit = /^(?:Digit|Numpad)([1-8])$/.exec(event.code)?.[1] ?? (/^[1-8]$/.test(event.key) ? event.key : undefined);
    if (key === 'arrowleft' || key === 'backspace') apply(step(items, state, -1));
    else if (atEnd) return;
    else if (key === 'arrowright') apply(step(items, state, 1));
    else if (key === 'y') respond(true);
    else if (key === 'n') respond(false);
    else if (key === 'u') apply(toggleFlag(items, state, 'unsure'));
    else if (key === 's') apply(toggleFlag(items, state, 'seen'));
    else if (digit !== undefined && state.mode === 'labels') apply(toggleLabel(items, state, LABEL_ORDER[Number(digit) - 1]!));
    else return;
    event.preventDefault();
  });

  render();
}

if (typeof document !== 'undefined') start(document);
