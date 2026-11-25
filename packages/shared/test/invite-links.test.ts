import { describe, expect, test } from 'bun:test';
import { inviteMessage, inviteToken } from '../src/invite-links';

// PRP-24: reading a pasted invite link, and the words an owner sends with it.

describe('invite links', () => {
  test('the code comes out of a full link, a link with a query or slash, or the bare code; anything else is refused', () => {
    const code = 'Ab3_kL9-zQ0pRs7tUv1wXy';
    expect(inviteToken(`https://hostels.example/join/${code}`)).toBe(code);
    expect(inviteToken(`  http://localhost:3000/join/${code}/?utm=wa `)).toBe(code);
    expect(inviteToken(code)).toBe(code);
    expect(inviteToken('https://hostels.example/hostels/sunrise')).toBeNull();
    expect(inviteToken('short')).toBeNull();
    expect(inviteToken(`https://hostels.example/join/${code}<script>`)).toBeNull();
  });

  test('the message says what the invite is for, carries the link, and how long it works', () => {
    expect(inviteMessage({ kind: 'stay', hostelName: 'Sunrise Residency', url: 'https://x/join/abc' })).toBe(
      "You're invited to your stay at Sunrise Residency on Hostels. Open this link and sign in with your number to join: https://x/join/abc (works for 7 days)",
    );
    expect(inviteMessage({ kind: 'team', hostelName: 'Sunrise Residency', url: 'u' })).toContain('the Sunrise Residency team');
  });
});
