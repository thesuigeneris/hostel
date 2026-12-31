import 'server-only';
import { accessAllows, ApiError, type OwnerIssueSummary, type OwnerPlanTier, type OwnerSection, type TeamArea } from '@hostels/shared';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { api, currentUser, requireUser } from './api';

export const ownerHostel = cache(async (id: string) => {
  // A layout redirect does not stop the page from rendering, so a signed-out visitor is sent to log in before any read.
  await requireUser('/owner');
  try {
    return await (await api()).owner.hostel(id);
  } catch (e) {
    if (e instanceof ApiError && [403, 404].includes(e.status)) notFound();
    throw e;
  }
});

/** Owner-only sections answer "not found" to a hostel's manager or warden (PRP-23). */
export async function ownerOnlyHostel(id: string) {
  const h = await ownerHostel(id);
  if (h.access !== 'owner' && h.access !== 'admin') notFound();
  return h;
}

/** A section a team role may open when it grants the area; anyone else gets "not found". */
export async function hostelFor(id: string, area: TeamArea) {
  const h = await ownerHostel(id);
  if (!accessAllows(h.access, area)) notFound();
  return h;
}

/** Pages across all of an owner's hostels (payouts, a new listing) are for owners and admins only. */
export async function requireOwnerRole() {
  const user = await currentUser();
  if (user?.role !== 'owner' && user?.role !== 'admin') notFound();
}

/** Issues waiting over a day for the owner's answer, for the Issues tab badges. A failure only hides the badge. */
export const issueSummary = cache(async (): Promise<OwnerIssueSummary> => {
  try {
    return await (await api()).owner.issueSummary();
  } catch {
    return { needsResponse: 0, byHostel: {} };
  }
});

const RANK: Record<OwnerPlanTier, number> = { free: 0, pro: 1, partner: 2 };
export const hasPlan = (effective: OwnerPlanTier, needed: OwnerPlanTier) => RANK[effective] >= RANK[needed];

/** Where each next step on the owner's home leads, on the website. */
export function sectionHref(hostelId: string, section: OwnerSection) {
  const base = `/owner/hostels/${hostelId}`;
  return { listing: base, rooms: `${base}/rooms`, plan: `${base}/plan`, issues: `${base}/community`, dashboard: `${base}/dashboard` }[section];
}

/** "3 waiting for your reply", for screen readers next to a count badge. */
export const waitingLabel = (n: number) => `${n} ${n === 1 ? 'issue' : 'issues'} waiting for your reply`;
