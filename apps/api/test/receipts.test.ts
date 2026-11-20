import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { activeSubscriber, admin, liveHostel, liveSubscriber, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-14: a receipt for every bill a resident paid, built from the bill itself.

let hostel: { id: string; name: string };
let room: { id: string };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  const h = await liveHostel(await newOwner(), await admin(), { partner: true });
  hostel = h.hostel;
  room = h.rooms[0]!;
});

afterEach(() => setClock(null));

type Receipt = { lines: { label: string; amount: number }[]; total: number };
const receipt = (token: string | undefined, id: string) => call(`/me/invoices/${id}/receipt`, { token });
const linesAddUp = (r: Receipt) => r.lines.reduce((n, l) => n + l.amount, 0) === r.total;

describe('payment receipts', () => {
  test('the payer gets the receipt of a paid bill; its lines add up; real money is marked real', async () => {
    const t = await newTenant('Asha Rao');
    const { invoice } = await liveSubscriber(t.token, hostel.id, room.id);
    const bill = (await call('/me/invoices', { token: t.token })).body.find((b: { id: string }) => b.id === invoice.id);

    const res = await receipt(t.token, invoice.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      invoiceId: invoice.id,
      real: true,
      paymentMode: 'razorpay_live',
      payer: { name: 'Asha Rao', phone: t.phone },
      hostel: { name: hostel.name },
      period: { start: bill.periodStart, end: bill.periodEnd },
      total: bill.totalAmount,
      paidAt: bill.paidAt,
    });
    expect(res.body.paymentRef).toMatch(/^pay_/);
    expect(res.body.lines.map((l: { label: string }) => l.label)).toEqual(['Rent', 'Food']);
    expect(linesAddUp(res.body)).toBe(true);
  });

  test('a simulated payment is never passed off as real money; meal credit shows as a minus line', async () => {
    const t = await newTenant();
    const { invoice } = await activeSubscriber(t.token, hostel.id, room.id);
    // A bill that carried credit for skipped meals.
    const [bill] = await getDb().select().from(schema.invoices).where(eq(schema.invoices.id, invoice.id));
    await getDb()
      .update(schema.invoices)
      .set({ creditAmount: 240, totalAmount: bill!.totalAmount - 240 })
      .where(eq(schema.invoices.id, invoice.id));

    const res = await receipt(t.token, invoice.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ real: false, paymentMode: 'simulated', total: bill!.totalAmount - 240 });
    expect(res.body.lines.at(-1)).toEqual({ label: 'Credit for skipped meals', amount: -240 });
    expect(linesAddUp(res.body)).toBe(true);
  });

  test('only the payer sees it, and only for a paid bill', async () => {
    const t = await newTenant();
    const { invoice } = await activeSubscriber(t.token, hostel.id, room.id);
    const other = await newTenant();
    expect((await receipt(other.token, invoice.id)).status).toBe(404);
    expect((await receipt(undefined, invoice.id)).status).toBe(401);
    expect((await receipt(t.token, 'inv_none')).status).toBe(404);

    // A bill not yet paid has no receipt.
    const unpaid = await call(`/hostels/${hostel.id}/subscribe`, { token: other.token, body: { roomTypeId: room.id, mealPlan: 'full', diet: 'veg' } });
    expect(unpaid.status).toBe(201);
    expect((await receipt(other.token, unpaid.body.invoice.id)).status).toBe(404);
  });
});
