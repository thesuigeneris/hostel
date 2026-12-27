import { afterEach, beforeEach, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { hmacHex } from '../src/lib/crypto';
import { runJobs } from '../src/services/jobs';
import { admin, liveHostel, newOwner, newTenant, nextPaymentId, withRazorpay } from './fixtures';
import { call, resetDb } from './helpers';

// A plan whose bed hold expired isn't counted when food is turned off, so food can go off in that window;
// a late payment must then not bring the plan back with food (it becomes a refund due).

let ownerToken: string;
let hostel: { id: string };
let room: { id: string };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-10T06:00:00Z');
  ownerToken = await newOwner();
  const adminToken = await admin();
  const h = await liveHostel(ownerToken, adminToken, { partner: true });
  hostel = h.hostel;
  room = h.rooms[0]!;
});
afterEach(() => setClock(null));

function webhook(orderId: string, paymentId: string) {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });
  return call('/webhooks/razorpay', { body, headers: { 'x-razorpay-signature': hmacHex('test-webhook-secret', body) } });
}

test('a late payment does not bring back a food plan at a hostel that turned food off meanwhile', async () => {
  const t = await newTenant('Asha');
  const hold = await withRazorpay('live', async () => {
    const sub = await call(`/hostels/${hostel.id}/subscribe`, { token: t.token, body: { roomTypeId: room.id, mealPlan: 'full', diet: 'veg' } });
    expect(sub.status).toBe(201);
    const order = await call(`/payments/${sub.body.invoice.id}/order`, { token: t.token, method: 'POST' });
    return { invoiceId: sub.body.invoice.id as string, orderId: order.body.orderId as string };
  });
  setClock('2026-11-10T06:31:00Z');
  expect((await runJobs()).expiredSubscriptions).toBeGreaterThan(0);

  const off = await call(`/owner/hostels/${hostel.id}`, { token: ownerToken, method: 'PATCH', body: { foodAvailable: false } });
  expect(off.status).toBe(200);

  await withRazorpay('live', async () => {
    expect((await webhook(hold.orderId, nextPaymentId())).status).toBe(200);
  });
  const me = (await call('/me/subscription', { token: t.token })).body;
  const hostels = (await call('/owner/hostels', { token: ownerToken })).body as { id: string; foodAvailable: boolean }[];
  const foodHere = hostels.find((h) => h.id === hostel.id)!.foodAvailable;
  // The invariant the change claims: never food off with an open food plan.
  setClock('2026-12-05T06:00:00Z');
  await runJobs();
  const bills = (await call('/me/invoices', { token: t.token })).body as { periodStart: string; foodAmount: number; status: string }[];
  expect(me?.subscription?.status === 'active' && me?.subscription?.mealPlan !== 'none' && !foodHere).toBe(false);
});
