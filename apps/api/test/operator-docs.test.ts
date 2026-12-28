import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MSG91_TEMPLATE_PREFIX, MSG91_TEMPLATE_SETTINGS } from '../src/lib/notify-drivers';

// Production with NOTIFY_SMS_DRIVER=msg91 refuses to start unless every MSG91_TEMPLATE_SETTINGS entry is set
// (config-check.ts). The files operators copy, and the docs they read, must name every one of them, and say how many.
const ROOT = join(import.meta.dir, '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

describe('operator docs name every MSG91 notice template the production check requires', () => {
  test.each(['apps/api/.env.example', 'deploy/.env.prod.example'])('%s has a line for each template', (file) => {
    const lines = read(file).split('\n');
    const missing = MSG91_TEMPLATE_SETTINGS.filter((name) => !lines.some((l) => l.startsWith(`${name}=`)));
    expect(missing).toEqual([]);
  });

  test('README names each template (in full or as …_SUFFIX) and gives the right count', () => {
    const text = read('README.md');
    const missing = MSG91_TEMPLATE_SETTINGS.filter(
      (name) => !text.includes(`\`${name}\``) && !text.includes(`\`…_${name.slice(MSG91_TEMPLATE_PREFIX.length)}\``),
    );
    expect(missing).toEqual([]);
    expect(text).toContain(`the ${NUMBER_WORDS[MSG91_TEMPLATE_SETTINGS.length]} templates below`);
  });

  test('docs/RUN.md lists each template and GO-LIVE gives the right count', () => {
    const run = read('docs/RUN.md');
    expect(MSG91_TEMPLATE_SETTINGS.filter((name) => !run.includes(`\`${name}\``))).toEqual([]);
    expect(read('docs/GO-LIVE.md')).toContain(`${NUMBER_WORDS[MSG91_TEMPLATE_SETTINGS.length]} notice templates`);
  });
});
