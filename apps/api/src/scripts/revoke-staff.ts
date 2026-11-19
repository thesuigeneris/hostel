/**
 * Takes staff away from an account (the other half of `staff:grant`). Run on the server:
 *   bun run staff:revoke 9876543210
 * Live sessions lose it at their next request.
 */
import { phoneSchema } from '@hostels/shared';
import { closeDb } from '../db';
import { revokeStaff } from '../services/staff';

const parsed = phoneSchema.safeParse(process.argv[2] ?? '');
if (!parsed.success) {
  console.error('usage: bun run staff:revoke <10-digit phone>');
  process.exit(1);
}
try {
  const { user, wasStaff } = await revokeStaff(parsed.data);
  console.log(wasStaff ? `${user.phone} (${user.name || 'no name'}) is no longer staff; now ${user.role}` : `${user.phone} was not staff`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
