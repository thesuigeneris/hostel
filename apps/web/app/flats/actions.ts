'use server';

import type { FlatInput } from '@hostels/shared';
import { num, run, str } from '@/lib/actions';
import { api } from '@/lib/api';
import { uploadPhotos } from '@/lib/upload';

// PRP-17: flats and rooms. Listing actions go back to /flats/mine; asking and reporting go back to the listing.

const mine = '/flats/mine';
const orNull = (form: FormData, key: string) => str(form, key) || null;
const coord = (form: FormData, key: string) => (str(form, key) ? Number(str(form, key)) : null);

/** The listing fields from the form; photos are uploaded separately. */
function fields(form: FormData): Omit<FlatInput, 'photos'> {
  return {
    kind: str(form, 'kind') as FlatInput['kind'],
    layout: orNull(form, 'layout') as FlatInput['layout'],
    roomType: orNull(form, 'roomType') as FlatInput['roomType'],
    roomFor: orNull(form, 'roomFor') as FlatInput['roomFor'],
    title: str(form, 'title'),
    description: str(form, 'description'),
    area: str(form, 'area'),
    address: str(form, 'address'),
    lat: coord(form, 'lat'),
    lng: coord(form, 'lng'),
    rent: num(form, 'rent'),
    deposit: num(form, 'deposit'),
    maintenance: num(form, 'maintenance'),
    furnishing: str(form, 'furnishing') as FlatInput['furnishing'],
    availableFrom: str(form, 'availableFrom'),
    suits: str(form, 'suits') as FlatInput['suits'],
    amenities: form.getAll('amenities').map(String) as FlatInput['amenities'],
    rules: str(form, 'rules'),
  };
}

export async function createFlatAction(form: FormData) {
  await run('/flats/new', async () => {
    const client = await api();
    const photos = await uploadPhotos(client, form, 'listing', 'photos');
    return client.flats.create({ ...fields(form), photos });
  }, { to: `${mine}?ok=${encodeURIComponent('Sent for review. It goes live once we approve it.')}` });
}

export async function updateFlatAction(form: FormData) {
  const id = str(form, 'flatId');
  await run(`/flats/${id}/edit`, async () => {
    const client = await api();
    const photos = await uploadPhotos(client, form, 'listing', 'photos');
    return client.flats.update(id, { ...fields(form), photos, removePhotos: form.getAll('removePhotos').map(String) });
  }, { to: `${mine}?ok=${encodeURIComponent('Saved and sent for review again.')}` });
}

export async function renewFlatAction(form: FormData) {
  await run(mine, async () => (await api()).flats.renew(str(form, 'flatId')), { ok: 'Renewed: it shows for another 30 days.' });
}

export async function withdrawFlatAction(form: FormData) {
  await run(mine, async () => (await api()).flats.withdraw(str(form, 'flatId')), { ok: 'Taken down. Requests still waiting were declined.' });
}

export async function answerFlatRequestAction(form: FormData) {
  const accept = str(form, 'answer') === 'accept';
  const id = str(form, 'requestId');
  await run(mine, async () => (accept ? (await api()).flats.accept(id) : (await api()).flats.decline(id)), {
    ok: accept ? 'Accepted. They can now see your number.' : 'Declined',
  });
}

export async function askFlatAction(form: FormData) {
  const id = str(form, 'flatId');
  await run(`/flats/${id}`, async () => (await api()).flats.ask(id, { preferredDate: str(form, 'preferredDate'), message: str(form, 'message') }), {
    ok: 'Request sent. You’ll see their number here once they accept.',
  });
}

export async function reportFlatAction(form: FormData) {
  const id = str(form, 'flatId');
  await run(`/flats/${id}`, async () => (await api()).flats.report(id, str(form, 'reason')), { ok: 'Reported. Our team will look at it.' });
}
