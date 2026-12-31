/**
 * Whether the quickstart may load demo data into a database. It only ever seeds an empty database or one it made
 * itself, and it never wipes one that may hold real people's accounts.
 */

/** Stored as the database's comment, so a later run knows the database is the quickstart's own. */
export const MARKER_CREATED = 'hostels-quickstart:created';
export const MARKER_SEEDED = 'hostels-quickstart:seeded';
export type Marker = 'created' | 'seeded' | null;

export function readMarker(comment: string | null | undefined): Marker {
  if (comment === MARKER_SEEDED) return 'seeded';
  if (comment === MARKER_CREATED) return 'created';
  return null;
}

/** Every phone the seed gives its people: 9000000001 to 9000000006 and 9000000100 to 9000000113 (seed.ts). */
export const SEED_PHONE_PATTERN = '^9000000[0-9]{3}$';

export type DbState = {
  /** This run created the database a moment ago. */
  createdNow: boolean;
  marker: Marker;
  /** Tables in the `public` schema (Drizzle keeps its own bookkeeping in the `drizzle` schema). */
  publicTables: number;
  hasUsersTable: boolean;
  hasDemoColumn: boolean;
  users: number;
  /** Users not flagged `is_demo`: people who signed up or were added by hand. */
  nonDemoUsers: number;
  /** Non-demo users whose phone is not one the seed gives out. */
  nonSeedPhoneUsers: number;
};

export type DbDecision =
  | { action: 'seed' }
  | { action: 'reset_and_seed'; why: string }
  | { action: 'keep'; note?: string }
  | { action: 'refuse'; reason: string };

export function decideDatabase(s: DbState): DbDecision {
  if (s.createdNow) return { action: 'seed' };

  if (s.marker === 'created') {
    // The quickstart made this database and loading the demo data never finished (the seed marks its people demo
    // only at its very end, so they still read as non-demo). The servers are started only after it finishes.
    if (!s.hasUsersTable || s.users === 0) return { action: 'seed' };
    if (s.nonSeedPhoneUsers === 0) return { action: 'reset_and_seed', why: 'the last run stopped while loading the demo data' };
    return { action: 'refuse', reason: `it holds ${s.nonSeedPhoneUsers} account(s) that the demo data doesn't make` };
  }

  if (!s.hasUsersTable) {
    if (s.publicTables === 0) return { action: 'seed' };
    return { action: 'refuse', reason: `it has ${s.publicTables} table(s) but none of this project's accounts, so it may belong to something else` };
  }
  if (s.users === 0) return { action: 'seed' };
  if (!s.hasDemoColumn) return { action: 'refuse', reason: "it has accounts from an older version and can't tell demo people from real ones" };
  if (s.nonDemoUsers > 0) {
    // People who signed up while trying the demo, in the quickstart's own database: keep them, never reseed.
    if (s.marker === 'seeded') return { action: 'keep', note: `${s.nonDemoUsers} account(s) made while trying the demo are kept` };
    return { action: 'refuse', reason: `it holds ${s.nonDemoUsers} account(s) that are not demo accounts` };
  }
  return { action: 'keep' };
}
