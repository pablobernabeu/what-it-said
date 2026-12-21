/** The script that sets the theme before the page is painted, run against stand-ins for the browser. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { PROJECT_DIR } from '../../src/store.ts';

const SCRIPT = readFileSync(join(PROJECT_DIR, 'site', 'theme.js'), 'utf8');
const KEY = 'what-it-said-theme';

interface Visit {
  dark?: boolean;
  local?: Map<string, string>;
  session?: Map<string, string>;
  /** Some browsers refuse storage to sites altogether, and then merely reaching for it throws. */
  blocked?: boolean;
}

function storage(map: Map<string, string>): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
  };
}

function visit({ dark = false, local = new Map(), session = new Map(), blocked = false }: Visit = {}): { theme: string | undefined; local: Map<string, string>; session: Map<string, string> } {
  const dataset: Record<string, string> = {};
  const browser = {
    document: { documentElement: { dataset } },
    matchMedia: () => ({ matches: dark, addEventListener: () => undefined }),
  };
  for (const [name, map] of [['localStorage', local], ['sessionStorage', session]] as const) {
    Object.defineProperty(browser, name, {
      get: () => {
        if (blocked) throw new Error('SecurityError');
        return storage(map);
      },
    });
  }
  runInNewContext(SCRIPT, browser);
  return { theme: dataset['theme'], local, session };
}

test('on a first visit the theme follows the system, and nothing is stored', () => {
  for (const dark of [true, false]) {
    const { theme, local, session } = visit({ dark });
    assert.equal(theme, dark ? 'dark' : 'light');
    assert.equal(local.size + session.size, 0);
  }
});

test('a theme chosen in the tab outranks the system', () => {
  assert.equal(visit({ dark: true, session: new Map([[KEY, 'light']]) }).theme, 'light');
  assert.equal(visit({ dark: false, session: new Map([[KEY, 'dark']]) }).theme, 'dark');
});

test('a theme that version 0.2.0 kept on the device is removed and no longer applies', () => {
  // The sister sites on pablobernabeu.github.io share this storage, so their keys must be left alone.
  const { theme, local, session } = visit({ dark: false, local: new Map([[KEY, 'dark'], ['kept-by-a-sister-site', 'dark']]) });
  assert.equal(theme, 'light');
  assert.deepEqual([...local.keys()], ['kept-by-a-sister-site']);
  assert.equal(session.size, 0);
});

test('where storage is blocked, the theme follows the system', () => {
  assert.equal(visit({ dark: true, blocked: true }).theme, 'dark');
});
