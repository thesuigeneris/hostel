import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq, or } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { clock, setClock } from '../src/lib/clock';
import { newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';
import { holdRow } from './latch';

// PRP-15: a household's shared rent and expenses: who paid, who owes whom. A record only; money never moves here.

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
});

afterEach(() => setClock(null));

type Member = { id: string; name: string; isMe: boolean; status: string };
type Detail = { id: string; me: string; members: Member[]; balances: Record<'rent' | 'expenses', { memberId: string; amount: number }[]>; settle: Record<'rent' | 'expenses', { from: string; to: string; amount: number }[]> };

const get = async (token: string, id: string) => (await call(`/households/${id}`, { token })).body as Detail;
const balanceOf = (d: Detail, bucket: 'rent' | 'expenses', memberId: string) => d.balances[bucket].find((b) => b.memberId === memberId)?.amount ?? 0;

/** Asha's flat with Ravi and Kiran in it, all joined. */
async function flat() {
  const asha = await newTenant('Asha Rao');
  const ravi = await newTenant('Ravi Kumar');
  const kiran = await newTenant('Kiran S');
  const created = await call('/households', { token: asha.token, body: { name: 'Flat 302', kind: 'flat' } });
  expect(created.status).toBe(201);
  const id = created.body.id as string;
  for (const [p, name] of [[ravi, 'Ravi Kumar'], [kiran, 'Kiran S']] as const) {
    const invited = await call(`/households/${id}/members`, { token: asha.token, body: { phone: p.phone, name } });
    expect(invited.status).toBe(201);
    const { invites } = (await call('/households', { token: p.token })).body;
    expect((await call(`/households/invites/${invites[0].memberId}/accept`, { token: p.token, method: 'POST' })).status).toBe(200);
  }
  const d = await get(asha.token, id);
  const idOf = (name: string) => d.members.find((m) => m.name === name)!.id;
  return { id, asha, ravi, kiran, m: { asha: idOf('Asha Rao'), ravi: idOf('Ravi Kumar'), kiran: idOf('Kiran S') } };
}

const expense = (token: string, id: string, body: Record<string, unknown>) =>
  call(`/households/${id}/expenses`, { token, body: { category: 'groceries', spentOn: '2026-11-20', ...body } });

describe('members', () => {
  test('create, invite by phone, accept or decline; an unproven phone never sees the invite', async () => {
    const f = await flat();
    expect((await get(f.asha.token, f.id)).members.map((m) => [m.name, m.status])).toEqual([
      ['Asha Rao', 'active'],
      ['Ravi Kumar', 'active'],
      ['Kiran S', 'active'],
    ]);
    // A password sign-up hasn't proven its phone: the invite stays hidden until a code proves it.
    const phone = nextPhone();
    const reg = await call('/auth/register', { body: { phone, password: 'a quiet room near the lake', name: 'Meena' } });
    await call(`/households/${f.id}/members`, { token: f.asha.token, body: { phone, name: 'Meena' } });
    expect((await call('/households', { token: reg.body.token })).body.invites).toEqual([]);
    const proven = await login(phone);
    const [invite] = (await call('/households', { token: proven })).body.invites;
    expect(invite).toMatchObject({ householdId: f.id, name: 'Flat 302', kind: 'flat', invitedBy: 'Asha Rao' });
    expect((await call(`/households/invites/${invite.memberId}/decline`, { token: proven, method: 'POST' })).status).toBe(200);
    expect((await get(f.asha.token, f.id)).members.map((m) => m.name)).not.toContain('Meena');
    // The same phone can't be invited twice while the first invite is open.
    expect((await call(`/households/${f.id}/members`, { token: f.asha.token, body: { phone: f.ravi.phone, name: 'Ravi' } })).status).toBe(409);
  });

  test('outsiders get 404 on everything', async () => {
    const f = await flat();
    const outsider = await newTenant();
    for (const [path, body] of [
      [`/households/${f.id}`, undefined],
      [`/households/${f.id}/month?month=2026-11`, undefined],
      [`/households/${f.id}/members`, { phone: nextPhone(), name: 'X' }],
      [`/households/${f.id}/expenses`, { description: 'x', amount: 10, category: 'other', spentOn: '2026-11-20', paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha] } }],
      [`/households/${f.id}/payments`, { from: f.m.asha, to: f.m.ravi, amount: 10, bucket: 'rent', paidOn: '2026-11-20' }],
    ] as const) {
      expect({ path, status: (await call(path, { token: outsider.token, body })).status }).toEqual({ path, status: 404 });
    }
  });

  test('my UPI ID shows to the others and clears with null; a bad ID, an outsider or someone who left is refused', async () => {
    const f = await flat();
    const upi = (token: string | undefined, body: unknown, id = f.id) => call(`/households/${id}/upi`, { token, method: 'PUT', body });
    const upiOf = async (memberId: string) => ((await call(`/households/${f.id}`, { token: f.asha.token })).body.members as { id: string; upiId: string | null }[]).find((x) => x.id === memberId)!.upiId;

    const saved = await upi(f.ravi.token, { upiId: '  ravi.kumar@okaxis  ' });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ id: f.m.ravi, isMe: true, upiId: 'ravi.kumar@okaxis' });
    expect(await upiOf(f.m.ravi)).toBe('ravi.kumar@okaxis');
    const longest = `${'a'.repeat(256)}@okaxis`;
    expect((await upi(f.kiran.token, { upiId: longest })).body).toMatchObject({ upiId: longest });
    for (const upiId of ['', 'ravi', 'ravi@', '@okaxis', 'ravi@1bank', 'r@okaxis', `${'a'.repeat(257)}@okaxis`, 'ravi kumar@okaxis', 42]) {
      expect({ upiId, status: (await upi(f.ravi.token, { upiId })).status }).toEqual({ upiId, status: 400 });
    }
    expect((await upi(f.ravi.token, {})).status).toBe(400);
    expect((await upi((await newTenant()).token, { upiId: 'x.y@okaxis' })).status).toBe(404);
    expect((await upi(f.ravi.token, { upiId: 'x.y@okaxis' }, 'hh_missing')).status).toBe(404);
    expect((await upi(undefined, { upiId: 'x.y@okaxis' })).status).toBe(401);
    expect(await upiOf(f.m.ravi)).toBe('ravi.kumar@okaxis');

    expect((await upi(f.ravi.token, { upiId: null })).body).toMatchObject({ upiId: null });
    expect(await upiOf(f.m.ravi)).toBeNull();
    // Kiran owes and is owed nothing, so Kiran may leave; a member who left cannot set one.
    expect((await call(`/households/${f.id}/leave`, { token: f.kiran.token, method: 'POST' })).body).toEqual({ ok: true });
    expect((await upi(f.kiran.token, { upiId: 'kiran@okaxis' })).status).toBe(404);
  });

  test('a household needs a name and a known kind; an invite is answered once, only by the invited phone', async () => {
    const asha = await newTenant('Asha Rao');
    const ravi = await newTenant('Ravi Kumar');
    const kiran = await newTenant('Kiran S');
    const other = await newTenant('Other Person');
    for (const body of [{}, { name: '', kind: 'flat' }, { name: '   ', kind: 'flat' }, { name: 'x'.repeat(61), kind: 'flat' }, { name: 'Flat 302', kind: 'hostel' }, { name: 'Flat 302' }]) {
      expect((await call('/households', { token: asha.token, body })).status).toBe(400);
    }
    expect((await call('/households', { body: { name: 'Flat 302', kind: 'flat' } })).status).toBe(401);
    expect((await call('/households')).status).toBe(401);
    expect((await call('/households', { token: asha.token })).body).toEqual({ households: [], invites: [] });

    const created = await call('/households', { token: asha.token, body: { name: 'x'.repeat(60), kind: 'family' } });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    for (const p of [ravi, kiran]) {
      expect((await call(`/households/${id}/members`, { token: asha.token, body: { phone: p.phone, name: 'Housemate' } })).status).toBe(201);
    }
    const inviteOf = async (token: string) => (await call('/households', { token })).body.invites[0].memberId as string;
    const answer = (token: string | undefined, action: 'accept' | 'decline', memberId: string) => call(`/households/invites/${memberId}/${action}`, { token, method: 'POST' });

    const forRavi = await inviteOf(ravi.token);
    expect((await answer(other.token, 'accept', forRavi)).status).toBe(404);
    expect((await answer(asha.token, 'decline', forRavi)).status).toBe(404);
    expect((await answer(ravi.token, 'accept', 'mem_missing')).status).toBe(404);
    expect((await answer(undefined, 'accept', forRavi)).status).toBe(401);
    expect((await answer(ravi.token, 'accept', forRavi)).body).toMatchObject({ id });
    expect((await answer(ravi.token, 'accept', forRavi)).status).toBe(404);
    expect((await answer(ravi.token, 'decline', forRavi)).status).toBe(404);

    // Accepting and declining at the same moment: exactly one answer applies.
    const forKiran = await inviteOf(kiran.token);
    const both = await Promise.all([answer(kiran.token, 'accept', forKiran), answer(kiran.token, 'decline', forKiran)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    const kiranStatus = ((await call(`/households/${id}`, { token: asha.token })).body.members as Member[]).find((x) => x.id === forKiran)?.status;
    expect(kiranStatus ?? 'declined').toBe(both[0]!.status === 200 ? 'active' : 'declined');
    expect((await call('/households', { token: asha.token })).body.households).toMatchObject([{ id, kind: 'family', members: both[0]!.status === 200 ? 3 : 2 }]);
  });
});

describe('expenses and balances', () => {
  test('an equal split stores 334/333/333; exact shares must add up; balances add to zero; rent stays apart', async () => {
    const f = await flat();
    const groceries = await expense(f.ravi.token, f.id, { description: 'Groceries', amount: 1000, paidBy: f.m.ravi, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    expect(groceries.status).toBe(201);
    expect(groceries.body.shares).toEqual([
      { memberId: f.m.asha, amount: 334 },
      { memberId: f.m.ravi, amount: 333 },
      { memberId: f.m.kiran, amount: 333 },
    ]);
    const wrong = await expense(f.ravi.token, f.id, { description: 'Pizza', amount: 500, paidBy: f.m.ravi, split: { type: 'exact', shares: [{ memberId: f.m.ravi, amount: 300 }, { memberId: f.m.kiran, amount: 100 }] } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toBe('The shares add up to ₹400, not ₹500.');
    // A payer or sharer must be in the household.
    const stranger = await expense(f.ravi.token, f.id, { description: 'X', amount: 100, paidBy: 'mem_none', split: { type: 'equal', members: [f.m.ravi] } });
    expect(stranger.status).toBe(400);

    await expense(f.asha.token, f.id, { description: 'November rent', amount: 30000, category: 'rent', paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    const d = await get(f.kiran.token, f.id);
    expect(balanceOf(d, 'rent', f.m.asha)).toBe(20000);
    expect(balanceOf(d, 'rent', f.m.kiran)).toBe(-10000);
    expect(balanceOf(d, 'expenses', f.m.ravi)).toBe(667);
    expect(balanceOf(d, 'expenses', f.m.asha)).toBe(-334);
    for (const bucket of ['rent', 'expenses'] as const) expect(d.balances[bucket].reduce((n, b) => n + b.amount, 0)).toBe(0);
    expect([...d.settle.rent].sort((a, b) => a.from.localeCompare(b.from))).toEqual(
      [
        { from: f.m.kiran, to: f.m.asha, amount: 10000 },
        { from: f.m.ravi, to: f.m.asha, amount: 10000 },
      ].sort((a, b) => a.from.localeCompare(b.from)),
    );
  });

  test('a payment moves only its bucket; only its two people record it; leaving needs a zero balance', async () => {
    const f = await flat();
    await expense(f.asha.token, f.id, { description: 'Rent', amount: 30000, category: 'rent', paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    await expense(f.ravi.token, f.id, { description: 'Milk', amount: 90, paidBy: f.m.ravi, split: { type: 'equal', members: [f.m.ravi, f.m.kiran] } });
    // Kiran can't record a payment between Ravi and Asha.
    expect((await call(`/households/${f.id}/payments`, { token: f.kiran.token, body: { from: f.m.ravi, to: f.m.asha, amount: 10000, bucket: 'rent', paidOn: '2026-11-20' } })).status).toBe(403);
    const paid = await call(`/households/${f.id}/payments`, { token: f.ravi.token, body: { from: f.m.ravi, to: f.m.asha, amount: 10000, bucket: 'rent', paidOn: '2026-11-20', note: 'Rent, Nov' } });
    expect(paid.status).toBe(201);
    const d = await get(f.ravi.token, f.id);
    expect(balanceOf(d, 'rent', f.m.ravi)).toBe(0);
    expect(balanceOf(d, 'expenses', f.m.ravi)).toBe(45);

    expect((await call(`/households/${f.id}/leave`, { token: f.ravi.token, method: 'POST' })).status).toBe(409);
    await call(`/households/${f.id}/payments`, { token: f.kiran.token, body: { from: f.m.kiran, to: f.m.ravi, amount: 45, bucket: 'expenses', paidOn: '2026-11-20' } });
    expect((await call(`/households/${f.id}/leave`, { token: f.ravi.token, method: 'POST' })).status).toBe(200);
    expect((await call(`/households/${f.id}`, { token: f.ravi.token })).status).toBe(404);
  });

  test('an expense or a payment naming someone part way through leaving waits for the leave, then is refused', async () => {
    const f = await flat();
    const hm = schema.householdMembers;
    const leaving = await holdRow('household_members', f.m.kiran, (tx) => tx.update(hm).set({ status: 'left', leftAt: clock.now() }).where(eq(hm.id, f.m.kiran)));
    const added = expense(f.asha.token, f.id, { description: 'Milk', amount: 90, paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.kiran] } });
    await leaving.queued(1);
    const paid = call(`/households/${f.id}/payments`, { token: f.asha.token, body: { from: f.m.asha, to: f.m.kiran, amount: 50, bucket: 'expenses', paidOn: '2026-11-20' } });
    await leaving.queued(2);
    await leaving.release();
    expect([(await added).status, (await paid).status]).toEqual([400, 400]);
    const db = getDb();
    const hp = schema.householdPayments;
    expect(await db.select().from(schema.householdExpenseShares).where(eq(schema.householdExpenseShares.memberId, f.m.kiran))).toEqual([]);
    expect(await db.select().from(hp).where(or(eq(hp.fromMember, f.m.kiran), eq(hp.toMember, f.m.kiran)))).toEqual([]);
    // A record naming only those still here is unaffected.
    expect((await expense(f.asha.token, f.id, { description: 'Bread', amount: 40, paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi] } })).status).toBe(201);
  });

  test('only who added an expense removes it; balances drop it; the month sums by category and person', async () => {
    const f = await flat();
    const milk = await expense(f.ravi.token, f.id, { description: 'Milk', amount: 90, paidBy: f.m.ravi, split: { type: 'equal', members: [f.m.ravi, f.m.kiran] } });
    await expense(f.asha.token, f.id, { description: 'Power bill', amount: 1500, category: 'utilities', paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    expect((await call(`/households/${f.id}/expenses/${milk.body.id}`, { token: f.asha.token, method: 'DELETE' })).status).toBe(403);

    const month = (await call(`/households/${f.id}/month?month=2026-11`, { token: f.kiran.token })).body;
    expect(month).toMatchObject({ month: '2026-11', total: 1590 });
    expect(month.byCategory).toEqual([
      { category: 'utilities', amount: 1500 },
      { category: 'groceries', amount: 90 },
    ]);
    expect(month.byMember.find((m: { memberId: string }) => m.memberId === f.m.kiran).amount).toBe(545);

    expect((await call(`/households/${f.id}/expenses/${milk.body.id}`, { token: f.ravi.token, method: 'DELETE' })).status).toBe(200);
    const d = await get(f.ravi.token, f.id);
    expect(balanceOf(d, 'expenses', f.m.ravi)).toBe(-500);
    expect(d.balances.expenses.reduce((n, b) => n + b.amount, 0)).toBe(0);
    expect((await call(`/households/${f.id}/month?month=2026-11`, { token: f.kiran.token })).body.total).toBe(1500);
  });

  test('an expense naming someone who has left, or is part way through leaving, stays as recorded', async () => {
    const f = await flat();
    const remove = (id: string) => call(`/households/${f.id}/expenses/${id}`, { token: f.asha.token, method: 'DELETE' });
    const milk = (await expense(f.asha.token, f.id, { description: 'Milk', amount: 90, paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.kiran] } })).body.id;
    const bread = (await expense(f.asha.token, f.id, { description: 'Bread', amount: 40, paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi] } })).body.id;
    await call(`/households/${f.id}/payments`, { token: f.kiran.token, body: { from: f.m.kiran, to: f.m.asha, amount: 45, bucket: 'expenses', paidOn: '2026-11-20' } });
    expect((await call(`/households/${f.id}/leave`, { token: f.kiran.token, method: 'POST' })).status).toBe(200);
    expect((await remove(milk)).body).toEqual({ error: 'invalid_state', message: 'Someone in this expense has left the household, so it stays as recorded' });
    const d = await get(f.asha.token, f.id);
    expect(balanceOf(d, 'expenses', f.m.kiran)).toBe(0);

    // Ravi's leave in flight: the removal waits for it, then refuses.
    const hm = schema.householdMembers;
    const leaving = await holdRow('household_members', f.m.ravi, (tx) => tx.update(hm).set({ status: 'left', leftAt: clock.now() }).where(eq(hm.id, f.m.ravi)));
    const removing = remove(bread);
    await leaving.queued(1);
    await leaving.release();
    expect((await removing).status).toBe(409);
    const [row] = await getDb().select({ removedAt: schema.householdExpenses.removedAt }).from(schema.householdExpenses).where(eq(schema.householdExpenses.id, bread));
    expect(row!.removedAt).toBeNull();
  });
});

describe('privacy', () => {
  test('my export has my households; deleting my account keeps the others’ balances and removes my name', async () => {
    const f = await flat();
    await expense(f.asha.token, f.id, { description: 'Rent', amount: 30000, category: 'rent', paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    const exported = (await call('/me/export', { token: f.kiran.token })).body;
    expect(exported.households.map((h: { name: string }) => h.name)).toEqual(['Flat 302']);

    await call('/auth/otp', { body: { phone: f.kiran.phone } });
    expect((await call('/me/delete', { token: f.kiran.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    const d = await get(f.asha.token, f.id);
    expect(d.members.find((m) => m.id === f.m.kiran)).toMatchObject({ name: 'Former member', status: 'left' });
    expect(balanceOf(d, 'rent', f.m.kiran)).toBe(-10000);
    expect(JSON.stringify(d)).not.toContain('Kiran');
  });

  test('my export has the expenses I paid, my shares and the payments I am part of, from each of my homes and no one else’s', async () => {
    const f = await flat();
    const room = (await call('/households', { token: f.kiran.token, body: { name: 'Room 4', kind: 'room' } })).body.id as string;
    await call(`/households/${room}/members`, { token: f.kiran.token, body: { phone: f.ravi.phone, name: 'Ravi Kumar' } });
    const { invites } = (await call('/households', { token: f.ravi.token })).body;
    await call(`/households/invites/${invites[0].memberId}/accept`, { token: f.ravi.token, method: 'POST' });
    const r = await get(f.kiran.token, room);
    const kiran2 = r.me;
    const ravi2 = r.members.find((x) => x.name === 'Ravi Kumar')!.id;

    await expense(f.kiran.token, f.id, { description: 'Milk', amount: 90, paidBy: f.m.kiran, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    await expense(f.asha.token, f.id, { description: 'Rent', amount: 30000, category: 'rent', paidBy: f.m.asha, split: { type: 'equal', members: [f.m.asha, f.m.ravi, f.m.kiran] } });
    await expense(f.ravi.token, f.id, { description: 'Soap', amount: 60, paidBy: f.m.ravi, split: { type: 'equal', members: [f.m.asha, f.m.ravi] } });
    await expense(f.kiran.token, room, { description: 'Water', amount: 40, paidBy: kiran2, split: { type: 'equal', members: [kiran2, ravi2] } });
    const pay = (token: string, id: string, from: string, to: string, amount: number) =>
      call(`/households/${id}/payments`, { token, body: { from, to, amount, bucket: 'expenses', paidOn: '2026-11-20' } });
    expect((await pay(f.kiran.token, f.id, f.m.kiran, f.m.asha, 45)).status).toBe(201);
    expect((await pay(f.asha.token, f.id, f.m.asha, f.m.ravi, 10)).status).toBe(201);
    expect((await pay(f.ravi.token, room, ravi2, kiran2, 20)).status).toBe(201);

    const exported = (await call('/me/export', { token: f.kiran.token })).body;
    const sorted = <T>(xs: T[]) => [...xs].sort();
    expect(sorted(exported.householdExpensesPaid.map((x: { description: string }) => x.description))).toEqual(['Milk', 'Water']);
    expect(sorted(exported.householdShares.map((x: { memberId: string }) => x.memberId))).toEqual(sorted([f.m.kiran, f.m.kiran, kiran2]));
    expect(sorted(exported.householdPayments.map((x: { amount: number }) => x.amount))).toEqual([20, 45]);
  });
});
