/**
 * The ledger: dated entries along a vertical rule. A change that one daily
 * check found is a point on the rule. A change known only to lie between two
 * dates is a broken stretch of it.
 */

import { heading, html, nothing } from './html.ts';
import type { Html } from './html.ts';
import { atOn, clock, datePair, day, longDate, withoutSharedYear } from './dates.ts';
import type { Link } from './layout.ts';
import { renderLeads } from './lead.ts';
import { dateLine } from './major-update.ts';
import { changeAnchor } from './paths.ts';
import { isArchived } from './record.ts';
import type { ChangeEntry } from './record.ts';
import { countInWords, SOURCE_NAMES } from './words.ts';

/** 'Found on 16 December 2026', or the two dates between which the change fell. */
export function when({ change, interval }: ChangeEntry): Html {
  const date = html`<time datetime="${day(change.before)}">${longDate(change.before)}</time>`;
  if (!isArchived(change)) return html`Found on <span class="half">${date}</span>`;
  if (!interval) return date;
  return html`<span class="half">Between ${withoutSharedYear(change.after, change.before)}</span> <span class="half">and ${longDate(change.before)}</span>`;
}

/** 'at 05:30', or 'between 05:23 and 05:41' for pages that one run read one after the other. */
function clocks(moments: string[]): string {
  const times = moments.map(clock).sort();
  const [first, last] = [times[0]!, times.at(-1)!];
  return first === last ? `at ${first}` : `between ${first} and ${last}`;
}

/** How exactly the moment is known. All entries share both days. */
export function evidence(entries: ChangeEntry[]): string {
  const { change, interval } = entries[0]!;
  const [seen, found] = [entries.map((entry) => entry.change.after), entries.map((entry) => entry.change.before)];
  const sameDay = day(change.after) === day(change.before);
  if (isArchived(change)) {
    const copies = `${interval ? 'Copies' : `Copies taken at ${clock(change.after)} and ${clock(change.before)}`} from ${SOURCE_NAMES[change.source]}`;
    return entries.length > 1 && !interval ? `Copies from ${SOURCE_NAMES[change.source]}` : copies;
  }
  return `Checked ${clocks(found)}. Last seen unchanged ${clocks(seen)}${sameDay ? '' : ` on ${withoutSharedYear(change.after, change.before)}`}.`;
}

/** The same in one line, for feeds. */
export function whenPlain({ change, interval }: ChangeEntry): string {
  if (!isArchived(change)) return `Found ${atOn(change.before)}, last seen unchanged ${atOn(change.after)}.`;
  if (!interval) return `Changed on ${longDate(change.before)} between ${clock(change.after)} and ${clock(change.before)}, as copies from ${SOURCE_NAMES[change.source]} show.`;
  return `Changed between ${datePair(change.after, change.before)}, as copies from ${SOURCE_NAMES[change.source]} show.`;
}

/** An old wording that came back, and a page that swings between two wordings. */
export function returnLine({ returned, swings }: ChangeEntry, to: (address: string) => string): Html {
  if (!returned) return nothing;
  const back = html`The <a href="${to(returned.address)}">wording of ${longDate(returned.version.seen)}</a> returned.`;
  return html`<p class="returned">${back}${swings > 1 ? ` The page changed ${countInWords(swings, 'time')} between the same two wordings within a fortnight.` : ''}</p>`;
}

function byDay(entries: ChangeEntry[]): ChangeEntry[][] {
  const days = new Map<string, ChangeEntry[]>();
  for (const entry of entries) {
    const key = [entry.change.source, day(entry.change.after), day(entry.change.before)].join();
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  return [...days.values()];
}

interface LedgerOptions {
  to: Link;
  /** Heading level of the dates. Titles of pages sit one level below. */
  level: 2 | 3;
  /** Left out on the page of a topic, where every entry would say the same. */
  withTopic?: boolean;
}

function renderEntry(entry: ChangeEntry, { to, level, withTopic = true }: LedgerOptions): Html {
  const { change, page, shown } = entry;
  const link = `${to(page.address)}#${changeAnchor(change.id)}`;
  return html`<article class="entry${shown ? '' : ' minor'}">
${heading(level + 1, html`<a href="${link}">${page.title}</a>`)}
${withTopic ? html`<p class="topic">${page.topic.name}</p>\n` : nothing}${returnLine(entry, to)}${renderLeads(entry, entry.account, link)}
${dateLine(entry)}
</article>
`;
}

export function renderLedger(entries: ChangeEntry[], options: LedgerOptions): Html {
  return html`<div class="ledger">
${byDay(entries).map((own) => {
    const first = own[0]!;
    const classes = ['day', first.interval ? 'interval' : 'point', ...(own.some((entry) => entry.shown) ? [] : ['minor'])];
    return html`<section class="${classes.join(' ')}">
<header>${heading(options.level, when(first))}<p class="source">${evidence(own)}</p></header>
<div class="entries">
${own.map((entry) => renderEntry(entry, options))}</div>
</section>
`;
  })}</div>`;
}

/** The newest entries that are shown by default, with the minor ones that fall between them. */
export function latest(changes: ChangeEntry[], limit: number): ChangeEntry[] {
  const chosen: ChangeEntry[] = [];
  let shown = 0;
  let minor = 0;
  for (const entry of changes) {
    if (entry.shown && shown++ >= limit) break;
    if (!entry.shown && minor++ >= limit) continue;
    chosen.push(entry);
  }
  return chosen;
}

/**
 * The switch for minor edits. It is a plain checkbox that the stylesheet reads,
 * so it works without scripts.
 */
export function minorSwitch(entries: ChangeEntry[]): Html {
  const minor = entries.filter((entry) => !entry.shown).length;
  if (minor === 0) return nothing;
  return html`<p class="switch"><label><input type="checkbox" class="show-minor"> Show minor edits too (${minor})</label></p>`;
}
