import { describe, expect, test } from 'bun:test';
import { locationMemory } from '../lib/lastLocation';

describe('screen restored after Android recreates the app', () => {
  test('a cold start has nothing to restore', () => {
    expect(locationMemory().restoreTarget('/')).toBeNull();
  });

  test('a recreated tree returns to the screen the person was on', () => {
    const m = locationMemory();
    m.remember('/admin/listings');
    expect(m.restoreTarget('/')).toBe('/admin/listings');
  });

  test('a tree that opens on the remembered screen stays put', () => {
    const m = locationMemory();
    m.remember('/profile');
    expect(m.restoreTarget('/profile')).toBeNull();
  });
});
