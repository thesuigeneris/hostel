import { z } from 'zod';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from './household';
import { photoInputSchema } from './schemas';
import { isValidDate } from './time';

/**
 * Partner offers (PRP-18): brand coupons, filled in by an admin once each deal is signed. No partner is invented,
 * and no money or points are held: a claim records that a person took the code.
 */

export const OFFER_AUDIENCES = ['everyone', 'residents', 'owners'] as const;
export type OfferAudience = (typeof OFFER_AUDIENCES)[number];
export const OFFER_AUDIENCE_LABEL: Record<OfferAudience, string> = {
  everyone: 'Everyone signed in',
  residents: 'Residents with a running plan',
  owners: 'Hostel owners',
};

/** Only web links: no javascript: or other schemes in a link people tap. */
const webLink = z
  .string()
  .trim()
  .max(300)
  .refine((v) => /^https?:\/\/[^\s]+$/i.test(v), 'Use a link starting with https://');
const dayField = z.string().refine(isValidDate, 'Use YYYY-MM-DD');

export const brandInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).default(''),
  link: webLink,
  /** An upload receipt from `POST /uploads` (purpose `listing`), never an outside image link. */
  logo: photoInputSchema.shape.photo.nullable().optional(),
});
export const brandUpdateSchema = z.object({ active: z.boolean() });

export const offerInputSchema = z
  .object({
    brandId: z.string().min(1).max(64),
    title: z.string().trim().min(1).max(80),
    details: z.string().trim().max(300).default(''),
    terms: z.string().trim().max(500).default(''),
    code: z.string().trim().max(40).nullable().optional(),
    link: webLink.nullable().optional(),
    startsOn: dayField,
    endsOn: dayField,
    audience: z.enum(OFFER_AUDIENCES),
    totalLimit: z.number().int().min(1).max(1_000_000).nullable().optional(),
    /** The household spending category the offer is shown beside. */
    spendCategory: z.enum(EXPENSE_CATEGORIES).nullable().optional(),
    active: z.boolean().default(true),
  })
  .refine((o) => !!o.code || !!o.link, { message: 'Add a coupon code or a link', path: ['code'] })
  .refine((o) => o.endsOn >= o.startsOn, { message: 'The offer must end on or after it starts', path: ['endsOn'] });
export const offerUpdateSchema = z.object({ active: z.boolean() });

export type BrandInput = z.input<typeof brandInputSchema>;
export type OfferInput = z.input<typeof offerInputSchema>;

export type Brand = { id: string; name: string; description: string; link: string; logoUrl: string | null; active: boolean };
export type AdminOffer = {
  id: string;
  brand: { id: string; name: string };
  title: string;
  details: string;
  terms: string;
  code: string | null;
  link: string | null;
  startsOn: string;
  endsOn: string;
  audience: OfferAudience;
  totalLimit: number | null;
  spendCategory: ExpenseCategory | null;
  /** People who took the code: the brand's monthly report. */
  claims: number;
  active: boolean;
};
/** An offer as a person sees it. The code appears only once they've claimed it. */
export type OfferView = {
  id: string;
  title: string;
  details: string;
  terms: string;
  endsOn: string;
  link: string | null;
  brand: { name: string; link: string; logoUrl: string | null };
  claimed: boolean;
  code: string | null;
};
export type OfferClaim = { code: string | null; link: string | null };
