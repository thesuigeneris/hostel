import type { AdminHostel, Hostel, HostelPhoto, RoomType, User } from '@hostels/shared';
import type { schema } from '../db';
import { photoUrl } from '../lib/uploads';

type Row<T extends { $inferSelect: unknown }> = T['$inferSelect'];

export function toUser(r: Row<typeof schema.users>): User {
  return {
    id: r.id,
    phone: r.phone,
    name: r.name,
    email: r.email,
    role: r.role,
    createdAt: r.createdAt.toISOString(),
    phoneVerified: r.phoneVerifiedAt !== null,
    emailVerified: r.emailVerifiedAt !== null && r.email !== null,
    hasPassword: r.passwordHash !== null,
    isDemo: r.isDemo,
    emailReminders: r.emailReminders,
    smsReminders: r.smsReminders,
  };
}

/**
 * Listed field by field on purpose. Spreading the row would publish every column we add next and
 * the compiler would not say a word; this way a new column stays private until someone adds it.
 */
export function toHostel(r: Row<typeof schema.hostels>): Hostel {
  return {
    id: r.id,
    ownerId: r.ownerId,
    slug: r.slug,
    name: r.name,
    description: r.description,
    city: r.city,
    area: r.area,
    address: r.address,
    lat: r.lat,
    lng: r.lng,
    genderType: r.genderType,
    amenities: r.amenities,
    rules: r.rules,
    contactPhone: r.contactPhone,
    whatsappPhone: r.whatsappPhone,
    foodAvailable: r.foodAvailable,
    status: r.status,
    partnerStatus: r.partnerStatus,
    platformFeePct: r.platformFeePct,
    rejectionReason: r.rejectionReason,
    createdAt: r.createdAt.toISOString(),
  };
}

export function toAdminHostel(r: Row<typeof schema.hostels>): AdminHostel {
  return { ...toHostel(r), partnerRecheckSince: r.partnerRecheckSince?.toISOString() ?? null };
}

export function toPhoto(r: Row<typeof schema.hostelPhotos>): HostelPhoto {
  return { ...r, url: photoUrl(r.url) };
}

export function toRoomType(r: Row<typeof schema.roomTypes>): RoomType {
  return {
    id: r.id,
    hostelId: r.hostelId,
    sharing: r.sharing,
    monthlyRent: r.monthlyRent,
    advanceAmount: r.advanceAmount,
    totalBeds: r.totalBeds,
    bedsAvailable: r.bedsAvailable,
    bedsUpdatedAt: r.bedsUpdatedAt?.toISOString() ?? null,
  };
}
