import { safeEqual, sha256Hex } from './crypto';
import { env } from './env';
import { AppError } from './errors';

/**
 * Checks the `Authorization: Bearer <JOBS_TRIGGER_SECRET>` an outside scheduler sends to run the background jobs.
 * Without the setting the trigger is off in every mode (development and demo included), so nothing can run the jobs
 * from outside by default. Both sides are hashed first, so the comparison takes the same time whatever was sent.
 */
export function assertJobsTrigger(authorization: string | undefined) {
  const secret = env.jobsTriggerSecret;
  if (!secret) throw new AppError('unauthorized', 'The job trigger is off on this instance (JOBS_TRIGGER_SECRET is not set)');
  const given = /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1] ?? '';
  if (!safeEqual(sha256Hex(given), sha256Hex(secret))) throw new AppError('unauthorized', 'Send the job trigger secret as a bearer token');
}
