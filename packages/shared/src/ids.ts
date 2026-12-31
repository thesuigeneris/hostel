export type IdPrefix =
  | 'usr'
  // Shared homes (PRP-15): household, member, expense, payment between members.
  | 'hh'
  | 'mem'
  | 'exp'
  | 'hpay'
  // Household money (PRP-25): noted price, group order, order item.
  | 'hpr'
  | 'gor'
  | 'goi'
  // Partner offers (PRP-18): brand, offer.
  | 'brd'
  | 'ofr'
  // Roommates (PRP-16): profile, request, report.
  | 'rmp'
  | 'rmq'
  | 'rmr'
  // Flats and rooms (PRP-17): listing, request to see it, report.
  | 'flt'
  | 'frq'
  | 'frp'
  // Deposits (PRP-20), expenses (PRP-21).
  | 'dep'
  | 'xpn'
  | 'hst'
  | 'pho'
  | 'att'
  | 'rmt'
  | 'rch'
  | 'vis'
  | 'fdp'
  | 'mnw'
  | 'mni'
  | 'sub'
  | 'inv'
  | 'skp'
  | 'mov'
  | 'pay'
  | 'res'
  | 'rev'
  | 'flg'
  | 'iss'
  | 'isu'
  | 'pst'
  | 'cmt'
  | 'rpt'
  | 'opl'
  | 'oin'
  | 'rnt'
  | 'pap'
  | 'aud'
  | 'lch'
  | 'pex'
  | 'fpc'
  | 'rrm'
  | 'htm'
  | 'inl'
  // Email and text messages (outbox rows).
  | 'ntf'
  | 'evc';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Random id with a type prefix, e.g. `hst_3k9x0q2m7v1c8b4n`. 16 chars ≈ 82 bits. */
export function newId(prefix: IdPrefix): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${out}`;
}

/** Id for one opened edit form, sent with its save so that a repeated request is applied once; needs no crypto API. */
export function newSaveId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2).padEnd(10, '0').slice(0, 10)}`;
}
