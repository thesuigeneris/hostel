import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { admin, liveHostel, newOwner } from './fixtures';
import { call, resetDb } from './helpers';

/**
 * Whose copy of their data (DPDP right of access) carries a hostel's expenses and listing edits (ledger
 * OWNER-EXPORT-SCOPE): an owner's carries those on the hostels they own now, an admin's entries included, from their
 * time as owner; an admin's carries no other owner's records just because the admin entered or edited them.
 */

const OWNER_PHONE = '9876500000'; // the listing's contact number, from liveHostel
let ownerToken: string;
let adminToken: string;
let hostel: { id: string };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  hostel = (await liveHostel(ownerToken, adminToken, { partner: true })).hostel;
});

afterEach(() => setClock(null));

const addExpense = async (token: string, note: string) =>
  expect((await call(`/owner/hostels/${hostel.id}/expenses`, { token, body: { spentOn: '2026-11-08', category: 'electricity', amount: 4321, note } })).status).toBe(201);
const editListing = async (token: string, body: Record<string, unknown>) => expect((await call(`/owner/hostels/${hostel.id}`, { token, method: 'PATCH', body })).status).toBe(200);
const exportOf = async (token: string) => (await call('/me/export', { token })).body;
const notes = (copy: { hostelExpenses: { note: string }[] }) => copy.hostelExpenses.map((x) => x.note);

describe('hostel expenses and listing edits in a copy of my data', () => {
  test('an admin’s entries on an owner’s hostel go to the owner’s copy, not the admin’s', async () => {
    await editListing(adminToken, { contactPhone: '9876511111' });
    await addExpense(adminToken, 'Entered for the owner');

    const owners = await exportOf(ownerToken);
    expect(owners.listingChanges).toMatchObject([{ hostelId: hostel.id, changes: { contactPhone: [OWNER_PHONE, '9876511111'] } }]);
    expect(notes(owners)).toEqual(['Entered for the owner']);

    const admins = await exportOf(adminToken);
    expect(admins.hostelExpenses).toEqual([]);
    expect(admins.listingChanges).toEqual([]);
    const text = JSON.stringify(admins);
    expect(text).not.toContain(OWNER_PHONE);
    expect(text).not.toContain('Entered for the owner');
  });

  test('after a handover, the new owner gets only the admin entries from their own time', async () => {
    // No code path hands a hostel over yet, so the handover is simulated by moving the owner column directly.
    await addExpense(adminToken, 'Admin, before the new owner signed up');
    setClock('2026-11-10T06:00:00Z');
    const nextToken = await newOwner();
    const next = (await call('/me', { token: nextToken })).body.id as string;
    setClock('2026-11-11T06:00:00Z');
    await addExpense(adminToken, 'Admin, before the old owner’s last entry');
    setClock('2026-11-12T06:00:00Z');
    await addExpense(ownerToken, 'Old owner, last entry');
    await editListing(ownerToken, { name: 'Old Owner Residency' });
    setClock('2026-11-13T06:00:00Z');
    await getDb().update(schema.hostels).set({ ownerId: next }).where(eq(schema.hostels.id, hostel.id));
    setClock('2026-11-14T06:00:00Z');
    await addExpense(adminToken, 'Admin, for the new owner');
    await editListing(adminToken, { name: 'New Owner Residency' });

    const nexts = await exportOf(nextToken);
    expect(notes(nexts)).toEqual(['Admin, for the new owner']);
    expect(nexts.listingChanges).toMatchObject([{ changes: { name: ['Old Owner Residency', 'New Owner Residency'] } }]);

    // The old owner keeps what they entered themselves, and gets nothing an admin did there.
    const olds = await exportOf(ownerToken);
    expect(notes(olds)).toEqual(['Old owner, last entry']);
    expect(olds.listingChanges).toMatchObject([{ changes: { name: [expect.any(String), 'Old Owner Residency'] } }]);
  });

  test('an admin who owns a hostel gets their own entries on it, and none on other hostels', async () => {
    await addExpense(adminToken, 'On someone else’s hostel');
    const adminId = (await call('/me', { token: adminToken })).body.id as string;
    await getDb().update(schema.hostels).set({ ownerId: adminId }).where(eq(schema.hostels.id, hostel.id));
    setClock('2026-11-10T06:00:00Z');
    await addExpense(adminToken, 'On my own hostel');

    // Both are the admin's own entries on a hostel the admin owns now; once it is someone else's again, neither is.
    expect(notes(await exportOf(adminToken))).toEqual(['On someone else’s hostel', 'On my own hostel']);
    await getDb().update(schema.hostels).set({ ownerId: (await call('/me', { token: ownerToken })).body.id }).where(eq(schema.hostels.id, hostel.id));
    expect(notes(await exportOf(adminToken))).toEqual([]);
  });
});
