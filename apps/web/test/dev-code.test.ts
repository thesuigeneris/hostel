import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shownDevCode } from '../lib/dev-code';

// Security review G, NOTE-8: the pages showed any `dev`/`emailDev` query text as a "Dev code", in production too, so a
// crafted link could put words of the sender's choosing on the account page.

test('a development code is shown only outside production, and only when it is a code', () => {
  expect(shownDevCode('123456', 'development')).toBe('123456');
  expect(shownDevCode('123456', 'test')).toBe('123456');
  expect(shownDevCode('123456', 'production')).toBeUndefined();
  for (const junk of ['call +91 90000 00000 to unlock', '12345', '1234567', ' 123456', undefined, '']) expect(shownDevCode(junk, 'development')).toBeUndefined();
});

test('every page that echoes a code from the address goes through it', () => {
  for (const page of ['app/account/page.tsx', 'app/account/delete/page.tsx', 'app/login/page.tsx']) {
    const source = readFileSync(join(import.meta.dir, '..', page), 'utf8');
    expect(source, page).not.toMatch(/q\.(dev|emailDev)\b(?!\))/);
    expect(source, page).toContain('shownDevCode(');
  }
});
