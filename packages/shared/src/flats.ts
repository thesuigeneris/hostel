import { z } from 'zod';
import { photoInputSchema } from './schemas';
import { isValidDate } from './time';

/**
 * Flats and rooms to rent (PRP-17). A second kind of place beside hostels: reviewed before it goes live, live for
 * 30 days unless renewed. No fields about religion, caste or community.
 */

export const FLAT_KINDS = ['flat', 'room'] as const;
export const FLAT_LAYOUTS = ['1rk', '1bhk', '2bhk', '3bhk_plus'] as const;
export const ROOM_TYPES = ['private', 'shared'] as const;
export const ROOM_FOR = ['anyone', 'women', 'men'] as const;
export const FURNISHING = ['none', 'semi', 'full'] as const;
export const FLAT_SUITS = ['anyone', 'working', 'students', 'families'] as const;
export const FLAT_STATUSES = ['pending', 'live', 'rejected', 'withdrawn'] as const;
export const FLAT_REQUEST_STATUSES = ['pending', 'accepted', 'declined'] as const;
export const FLAT_AMENITIES = ['wifi', 'ac', 'geyser', 'washing_machine', 'fridge', 'parking', 'lift', 'power_backup', 'security', 'balcony'] as const;

export type FlatKind = (typeof FLAT_KINDS)[number];
export type FlatStatus = (typeof FLAT_STATUSES)[number];

/** A listing stays live this many days after approval or renewal. */
export const FLAT_LIVE_DAYS = 30;
export const FLAT_MAX_PHOTOS = 10;

export const FLAT_KIND_LABEL: Record<FlatKind, string> = { flat: 'Apartment (whole flat)', room: 'Room in a shared flat' };
export const FLAT_LAYOUT_LABEL: Record<(typeof FLAT_LAYOUTS)[number], string> = { '1rk': '1 RK', '1bhk': '1 BHK', '2bhk': '2 BHK', '3bhk_plus': '3 BHK or more' };
export const ROOM_TYPE_LABEL: Record<(typeof ROOM_TYPES)[number], string> = { private: 'Private room', shared: 'Shared room' };
export const ROOM_FOR_LABEL: Record<(typeof ROOM_FOR)[number], string> = { anyone: 'Anyone', women: 'Women only', men: 'Men only' };
export const FURNISHING_LABEL: Record<(typeof FURNISHING)[number], string> = { none: 'Unfurnished', semi: 'Semi-furnished', full: 'Fully furnished' };
export const FLAT_SUITS_LABEL: Record<(typeof FLAT_SUITS)[number], string> = { anyone: 'Anyone', working: 'Working people', students: 'Students', families: 'Families' };
export const FLAT_AMENITY_LABEL: Record<(typeof FLAT_AMENITIES)[number], string> = {
  wifi: 'Wi-Fi',
  ac: 'AC',
  geyser: 'Geyser',
  washing_machine: 'Washing machine',
  fridge: 'Fridge',
  parking: 'Parking',
  lift: 'Lift',
  power_backup: 'Power backup',
  security: 'Security',
  balcony: 'Balcony',
};
export const FLAT_STATUS_LABEL: Record<FlatStatus | 'expired', string> = {
  pending: 'Waiting for review',
  live: 'Live',
  rejected: 'Not approved',
  withdrawn: 'Taken down',
  expired: 'Expired: renew to show it again',
};

const rupeesField = (max: number) => z.coerce.number<number>().int().min(0).max(max);
const day = z.string().refine(isValidDate, 'Use a YYYY-MM-DD date');

const flatFields = z.object({
    kind: z.enum(FLAT_KINDS),
    layout: z.enum(FLAT_LAYOUTS).nullable().default(null),
    roomType: z.enum(ROOM_TYPES).nullable().default(null),
    roomFor: z.enum(ROOM_FOR).nullable().default(null),
    title: z.string().trim().min(5, 'Give it a title of at least 5 letters').max(100),
    description: z.string().trim().max(2000).default(''),
    area: z.string().trim().min(2).max(60),
    /** Shown only to the lister and reviewers, never in search or on the public page. */
    address: z.string().trim().min(5, 'Add the address (only reviewers see it)').max(300),
    lat: z.coerce.number<number>().min(-90).max(90).nullable().default(null),
    lng: z.coerce.number<number>().min(-180).max(180).nullable().default(null),
    rent: rupeesField(500_000).refine((n) => n >= 500, 'Rent is at least ₹500 a month'),
    deposit: rupeesField(5_000_000).default(0),
    maintenance: rupeesField(100_000).default(0),
    furnishing: z.enum(FURNISHING),
    availableFrom: day,
    suits: z.enum(FLAT_SUITS).default('anyone'),
    amenities: z.array(z.enum(FLAT_AMENITIES)).max(FLAT_AMENITIES.length).default([]),
    rules: z.string().trim().max(1000).default(''),
    /** New uploads; on an edit they are added to the photos already there. */
    photos: z.array(photoInputSchema.shape.photo).max(FLAT_MAX_PHOTOS).default([]),
  });

/** A whole flat needs its layout; a room needs its type and who it's for. */
function checkKind(f: { kind: FlatKind; layout: unknown; roomType: unknown; roomFor: unknown }, ctx: z.RefinementCtx) {
  if (f.kind === 'flat' && f.layout === null) ctx.addIssue({ code: 'custom', message: 'Choose the layout (1 RK, 1 BHK…)', path: ['layout'] });
  if (f.kind === 'room' && (f.roomType === null || f.roomFor === null)) {
    ctx.addIssue({ code: 'custom', message: 'Say if the room is private or shared, and who it’s for', path: ['roomType'] });
  }
}

export const flatInputSchema = flatFields.superRefine(checkKind);
export type FlatInput = z.input<typeof flatInputSchema>;
/** Editing also names photos to remove, by the links the lister was shown. */
export const flatUpdateSchema = flatFields.extend({ removePhotos: z.array(z.string().max(1000)).max(FLAT_MAX_PHOTOS).default([]) }).superRefine(checkKind);
export type FlatUpdate = z.input<typeof flatUpdateSchema>;
/** What the API works with once the input is checked and defaults are filled in. */
export type FlatData = z.output<typeof flatInputSchema>;
export type FlatUpdateData = z.output<typeof flatUpdateSchema>;
export type FlatSearchData = z.output<typeof flatSearchSchema>;

export const flatSearchSchema = z.object({
  area: z.string().trim().max(60).optional(),
  kind: z.enum(FLAT_KINDS).optional(),
  maxRent: z.coerce.number<number>().int().min(0).max(500_000).optional(),
  availableBy: day.optional(),
  limit: z.coerce.number<number>().int().min(1).max(50).default(20),
  offset: z.coerce.number<number>().int().min(0).max(10_000).default(0),
});
export type FlatSearch = z.input<typeof flatSearchSchema>;

export const flatReportSchema = z.object({ reason: z.string().trim().min(3).max(500) });

type FlatFields = {
  id: string;
  kind: FlatKind;
  layout: (typeof FLAT_LAYOUTS)[number] | null;
  roomType: (typeof ROOM_TYPES)[number] | null;
  roomFor: (typeof ROOM_FOR)[number] | null;
  title: string;
  area: string;
  rent: number;
  deposit: number;
  maintenance: number;
  furnishing: (typeof FURNISHING)[number];
  availableFrom: string;
  suits: (typeof FLAT_SUITS)[number];
  /** A field rep saw the place and checked the photos match. */
  visited: boolean;
  photos: string[];
};

/** In search: no address, and the pin rounded to about a kilometre. */
export type FlatCard = FlatFields & { approxPin: { lat: number; lng: number } | null; liveSince: string };
export type FlatDetail = FlatCard & { description: string; amenities: (typeof FLAT_AMENITIES)[number][]; rules: string; lister: string };

/** The lister's own view, with the address and where it stands. */
export type MyFlat = FlatFields & {
  description: string;
  amenities: (typeof FLAT_AMENITIES)[number][];
  rules: string;
  address: string;
  lat: number | null;
  lng: number | null;
  status: FlatStatus | 'expired';
  rejectReason: string | null;
  liveUntil: string | null;
};

/** A request to see a place. The lister sees the seeker's phone; the seeker sees the lister's only once accepted. */
export type FlatRequestView = {
  id: string;
  flat: { id: string; title: string; area: string };
  person: { name: string; phone: string | null };
  preferredDate: string;
  message: string;
  status: (typeof FLAT_REQUEST_STATUSES)[number];
  createdAt: string;
};

export type MyFlats = { listings: MyFlat[]; received: FlatRequestView[]; sent: FlatRequestView[] };

/** One line saying what it is, e.g. "2 BHK apartment · Semi-furnished" or "Private room, Women only · Fully furnished". */
export function flatSummary(f: Pick<FlatFields, 'kind' | 'layout' | 'roomType' | 'roomFor' | 'furnishing'>): string {
  const what =
    f.kind === 'flat'
      ? f.layout ? `${FLAT_LAYOUT_LABEL[f.layout]} apartment` : 'Apartment'
      : [f.roomType ? ROOM_TYPE_LABEL[f.roomType] : 'Room', f.roomFor && f.roomFor !== 'anyone' ? ROOM_FOR_LABEL[f.roomFor] : null].filter(Boolean).join(', ');
  return `${what} · ${FURNISHING_LABEL[f.furnishing]}`;
}

/** A listing in the review queue: everything the reviewer needs, the address and the lister's phone included. */
export type AdminFlat = MyFlat & { lister: { id: string; name: string; phone: string }; createdAt: string; reports: number };
export type AdminFlatReport = { id: string; reason: string; createdAt: string; flat: { id: string; title: string; area: string; status: FlatStatus } };
