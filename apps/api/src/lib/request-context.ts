import { AsyncLocalStorage } from 'node:async_hooks';
import type { HostelTeamRole, TeamArea } from '@hostels/shared';

/** What one request did that the audit log has to know about, gathered while it runs. */
export type RequestContext = {
  /** Hostels an admin acted on with the owner's powers (the admin bypass in `ownedHostel` and `requireMember`). */
  actingFor: Map<string, { hostelId: string; ownerId: string; hostelName: string }>;
  /** The part of the owner workspace this route belongs to, when a hostel team may use it (PRP-23). */
  teamArea?: TeamArea;
  /** Hostels a manager or warden acted on as the hostel during this request. */
  teamActing?: Map<string, { hostelId: string; hostelName: string; role: HostelTeamRole }>;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runInRequestContext<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}

/**
 * Notes that an admin used owner powers on someone else's hostel. Recorded once per hostel per request; the audit
 * middleware writes it only if the request was a change and it succeeded.
 */
export function noteAdminActing(user: { id: string; role: string }, hostel: { id: string; ownerId: string; name: string }) {
  if (user.role !== 'admin' || hostel.ownerId === user.id) return;
  storage.getStore()?.actingFor.set(hostel.id, { hostelId: hostel.id, ownerId: hostel.ownerId, hostelName: hostel.name });
}

/** Set by the owner-area guard for a route a hostel team may use. */
export function setTeamArea(area: TeamArea) {
  const ctx = storage.getStore();
  if (ctx) ctx.teamArea = area;
}

export const teamArea = (): TeamArea | undefined => storage.getStore()?.teamArea;

/** Notes that a team member acted for the hostel; the audit middleware writes it if the change succeeded. */
export function noteTeamActing(hostel: { id: string; name: string }, role: HostelTeamRole) {
  const ctx = storage.getStore();
  if (!ctx) return;
  ctx.teamActing ??= new Map();
  ctx.teamActing.set(hostel.id, { hostelId: hostel.id, hostelName: hostel.name, role });
}
