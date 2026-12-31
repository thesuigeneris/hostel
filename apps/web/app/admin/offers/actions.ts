'use server';

import type { ExpenseCategory, OfferAudience } from '@hostels/shared';
import { run, str } from '@/lib/actions';
import { api } from '@/lib/api';
import { uploadPhoto } from '@/lib/upload';

// PRP-18: admins add a brand once its deal is signed, then its offers. Staff can't (commercial terms).

const back = '/admin/offers';

export async function addBrandAction(form: FormData) {
  await run(
    back,
    async () => {
      const client = await api();
      // The logo goes through our own upload, like listing photos; outside image links are never stored.
      const logo = await uploadPhoto(client, form, 'listing', 'logo');
      return client.admin.addBrand({ name: str(form, 'name'), description: str(form, 'description'), link: str(form, 'link'), logo });
    },
    { ok: 'Brand added' },
  );
}

export async function setBrandActiveAction(form: FormData) {
  await run(back, async () => (await api()).admin.setBrandActive(str(form, 'brandId'), str(form, 'active') === 'true'), { ok: 'Brand updated' });
}

export async function addOfferAction(form: FormData) {
  const limit = str(form, 'totalLimit');
  await run(
    back,
    async () =>
      (await api()).admin.addOffer({
        brandId: str(form, 'brandId'),
        title: str(form, 'title'),
        details: str(form, 'details'),
        terms: str(form, 'terms'),
        code: str(form, 'code') || null,
        link: str(form, 'link') || null,
        startsOn: str(form, 'startsOn'),
        endsOn: str(form, 'endsOn'),
        audience: str(form, 'audience') as OfferAudience,
        totalLimit: limit ? Number(limit) : null,
        spendCategory: (str(form, 'spendCategory') || null) as ExpenseCategory | null,
      }),
    { ok: 'Offer added' },
  );
}

export async function setOfferActiveAction(form: FormData) {
  await run(back, async () => (await api()).admin.setOfferActive(str(form, 'offerId'), str(form, 'active') === 'true'), { ok: 'Offer updated' });
}
