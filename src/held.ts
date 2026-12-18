/**
 * Decides about the changes that a run held back because it found too many at
 * once (see `capture.ts`).
 *
 *   npm run release-held -- 2026-12-20          they are GOV.UK's editing
 *   npm run discard-held -- 2026-12-20          a template or a fault made them
 *   npm run discard-held -- 2026-12-20 /pip     the same for single pages
 *
 * The versions stay in the record either way, and a rebuild keeps the decision.
 */

import { parseArgs } from 'node:util';
import { countChanges } from './history.ts';
import { Store } from './store.ts';
import type { RunLog } from './types.ts';

type Decision = 'release' | 'discard';

/** Moves the pages in the log of the day from 'held' to the list that the decision asks for. */
function noteDecision(run: RunLog, decision: Decision, pages: string[]): RunLog {
  const held = (run.held ?? []).filter((path) => !pages.includes(path));
  const join = (paths: string[] = []): string[] => [...new Set([...paths, ...pages])];
  return {
    ...run,
    held: held.length > 0 ? held : undefined,
    ...(decision === 'release' ? { changed: join(run.changed) } : { discarded: join(run.discarded) }),
  };
}

/** Returns the pages with changes that were decided about. `only` limits the decision to some pages. */
export function decide(store: Store, decision: Decision, date: string, only: string[] = []): string[] {
  const index = store.readIndex();
  const run = store.readRun(date);
  if (!index || !run) throw new Error(`There is no run of ${date} in the record.`);

  const decided: string[] = [];
  const discarded = [...(index.discarded ?? [])];
  const pages = index.pages.map((state) => {
    if (!state.held || (only.length > 0 && !only.includes(state.path))) return state;
    const all = store.readChanges(state.path);
    const own = new Set(all.filter((change) => change.held && change.before >= run.started && change.before <= run.finished));
    if (own.size === 0) return state;
    const changes = decision === 'discard' ? all.filter((change) => !own.has(change)) : all.map((change) => (own.has(change) ? { ...change, held: undefined } : change));
    if (decision === 'discard') discarded.push(...[...own].map((change) => change.id));
    store.writeChanges(state.path, changes);
    decided.push(state.path);
    return { ...state, ...countChanges(changes) };
  });
  if (decided.length === 0) return [];
  store.writeIndex({ ...index, discarded: discarded.length > 0 ? discarded : undefined, pages });
  store.writeRun(noteDecision(run, decision, decided));
  return decided;
}

function main(): void {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [decision, date = '', ...only] = positionals;
  if ((decision !== 'release' && decision !== 'discard') || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Give the day of the run: npm run release-held -- 2026-12-20, or npm run discard-held -- 2026-12-20.');
  }
  const pages = decide(new Store(), decision, date, only);
  if (pages.length === 0) throw new Error(`No change of ${date} is waiting for a decision.`);
  console.log(`The changes of ${date} on ${pages.length} pages were ${decision === 'release' ? 'released' : 'discarded'}.`);
}

if (import.meta.main) main();
