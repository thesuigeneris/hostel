import type { User } from '@hostels/shared';
import { and, eq } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { notFound } from '../lib/errors';

// PRP-15: who may see and change a household. Shared by households.ts and household-ledger.ts.

const m = schema.householdMembers;
export type MemberRow = typeof m.$inferSelect;

/** The caller's active membership; to anyone else the household doesn't exist. */
export async function activeMember(user: User, householdId: string): Promise<MemberRow> {
  const [row] = await getDb()
    .select()
    .from(m)
    .where(and(eq(m.householdId, householdId), eq(m.userId, user.id), eq(m.status, 'active')));
  if (!row) throw notFound('Household');
  return row;
}

/** A member's name as the others see it; an erased one reads "Former member". */
export const shownName = (row: { name: string }) => row.name || 'Former member';
