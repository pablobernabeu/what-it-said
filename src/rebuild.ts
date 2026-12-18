/**
 * Derives every list of changes anew from the stored versions. Needed after
 * the rules for comparing or labelling have changed: `node src/rebuild.ts`.
 */

import { countChanges, rebuildChanges } from './history.ts';
import { Store } from './store.ts';
import type { PageState, RecordIndex } from './store.ts';

type Rules = Pick<RecordIndex, 'rulesChanged' | 'discarded'>;

export function rebuildPage(store: Store, state: PageState, { rulesChanged, discarded }: Rules): PageState {
  const versions = store.readVersions(state.path);
  versions.forEach((version, index) => {
    const repeats = version.hash === versions[index - 1]?.hash;
    if (repeats !== (version.repeats ?? false)) store.writeVersion({ ...version, repeats: repeats || undefined });
  });
  const changes = rebuildChanges(versions, store.readChanges(state.path), state.topic, rulesChanged, discarded);
  store.writeChanges(state.path, changes);
  return {
    ...state,
    firstSeen: versions[0]?.seen ?? state.firstSeen,
    versions: versions.filter((version, index) => version.hash !== versions[index - 1]?.hash).length,
    ...countChanges(changes),
  };
}

export function rebuildAll(store: Store): number {
  const index = store.readIndex();
  if (!index) throw new Error('There is no index to rebuild from. Run the capture first.');
  const pages = index.pages.map((state) => rebuildPage(store, state, index));
  store.writeIndex({ ...index, pages });
  return pages.reduce((total, page) => total + page.changes, 0);
}

if (import.meta.main) console.log(`${rebuildAll(new Store())} changes in the record.`);
