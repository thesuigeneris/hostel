import { expect, test } from 'bun:test';
import { demoDatabaseRefusal, demoNodeEnvRefusal } from './database-url';

// A non-local database never gets past start:demo's host check, however its address is spelled.

test('look-alike and smuggled hosts are refused', () => {
  for (const url of [
    'postgres://u:p@localhost.attacker.example/h',
    'postgres://u:p@127.0.0.1.nip.io/h',
    'postgres://u:p@localhost@db.example.in/h',
    'postgres://u:p@db.example.in#@localhost/h',
    'postgres://u:p@localhost,db.example.in/h',
    'postgres://u:p@localhost:5432,db.example.in:5432/h',
    'postgres://u:p@localhost/h?host=db.example.in',
    'postgres://u:p@localhost/h?sslmode=disable&hostaddr=203.0.113.4',
    'postgres://u:p@localhost/h?host=',
    'postgres://u:p@2130706433/h',
    'postgres://u:p@0.0.0.0/h',
    'postgres://u:p@[::ffff:203.0.113.4]/h',
    'not a url',
  ]) {
    expect(demoDatabaseRefusal(url)).not.toBeNull();
  }
});

test('the local spellings are accepted and the password never shows in a refusal', () => {
  for (const url of ['postgres://u:p@LOCALHOST/h', 'postgres://u:p@[0:0:0:0:0:0:0:1]:5432/h', 'postgresql://u:p@127.0.0.1/h?sslmode=disable']) {
    expect(demoDatabaseRefusal(url)).toBeNull();
  }
  expect(demoDatabaseRefusal('postgres://u:Sup3rSecret@db.example.in/h')).not.toContain('Sup3rSecret');
});

test('a local Unix-socket URL is refused too (stricter than needed)', () => {
  expect(demoDatabaseRefusal('postgresql:///hostels')).not.toBeNull();
});

test('NODE_ENV production in any case only blocks the exact value', () => {
  expect(demoNodeEnvRefusal('production')).not.toBeNull();
  // "Production" is not what Node/Next/Bun treat as production either, so letting it through is consistent.
  expect(demoNodeEnvRefusal('Production')).toBeNull();
});
