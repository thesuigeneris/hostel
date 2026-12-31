/**
 * Makes an existing account staff: a field rep who onboards hostels and never sees fees or money (PRP-13).
 * Run on the server, where shell access is the proof of authority: bun run staff:grant 9876543210
 */
import { phoneSchema } from '@hostels/shared';
import { closeDb } from '../db';
import { grantStaff } from '../services/staff';

const parsed = phoneSchema.safeParse(process.argv[2] ?? '');
if (!parsed.success) {
  console.error('usage: bun run staff:grant <10-digit phone>');
  process.exit(1);
}
try {
  const user = await grantStaff(parsed.data);
  console.log(`${user.phone} (${user.name || 'no name'}) is now staff`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
