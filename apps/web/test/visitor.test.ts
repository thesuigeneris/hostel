import { describe, expect, test } from 'bun:test';
import { pickVisitorAddress, visitorHeaders, WEB_FORWARD_HEADERS } from '../lib/visitor';

const secret = 's'.repeat(40);

describe('the visitor the website speaks for', () => {
  test('behind Caddy: the last X-Forwarded-For entry, the one Caddy wrote', () => {
    expect(pickVisitorAddress(new Headers({ 'x-forwarded-for': '10.0.0.1, 203.0.113.7' }), {})).toBe('203.0.113.7');
    expect(pickVisitorAddress(new Headers(), {})).toBeNull();
  });

  test("on another host: only the host's own client header, never a forwarded list the visitor could write", () => {
    const incoming = new Headers({ 'x-nf-client-connection-ip': '198.51.100.4', 'x-forwarded-for': '1.2.3.4' });
    expect(pickVisitorAddress(incoming, { visitorHeader: 'x-nf-client-connection-ip' })).toBe('198.51.100.4');
    expect(pickVisitorAddress(new Headers({ 'x-forwarded-for': '1.2.3.4' }), { visitorHeader: 'x-nf-client-connection-ip' })).toBeNull();
    // Should the host's header ever hold a list, only the entry the host wrote (the last) is believed.
    expect(pickVisitorAddress(new Headers({ 'x-nf-client-connection-ip': '6.6.6.6, 198.51.100.4' }), { visitorHeader: 'x-nf-client-connection-ip' })).toBe('198.51.100.4');
  });

  test('the shared secret and the visitor go to the API only when a secret is set', () => {
    const plain = visitorHeaders({ Accept: 'application/json' }, '203.0.113.7', {});
    expect(plain.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(plain.get(WEB_FORWARD_HEADERS.secret)).toBeNull();
    expect(plain.get('accept')).toBe('application/json');

    const forwarded = visitorHeaders(undefined, '203.0.113.7', { forwardSecret: secret });
    expect(forwarded.get(WEB_FORWARD_HEADERS.secret)).toBe(secret);
    expect(forwarded.get(WEB_FORWARD_HEADERS.visitor)).toBe('203.0.113.7');

    // No visitor to name: nothing is added, so the secret never rides on a request that names nobody.
    expect(visitorHeaders(undefined, null, { forwardSecret: secret }).get(WEB_FORWARD_HEADERS.secret)).toBeNull();
  });
});
