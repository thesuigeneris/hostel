import { describe, expect, test } from 'bun:test';
import { liveBinding } from '../lib/liveBinding';

describe('live router binding', () => {
  test('a tree torn down after its replacement mounted leaves the replacement bound', () => {
    const b = liveBinding<string>();
    const releaseOld = b.bind('old tree');
    b.bind('new tree');
    releaseOld();
    expect(b.current()).toBe('new tree');
  });

  test('the tree on screen releases its own binding when it unmounts', () => {
    const b = liveBinding<string>();
    const release = b.bind('only tree');
    release();
    expect(b.current()).toBeNull();
  });
});
