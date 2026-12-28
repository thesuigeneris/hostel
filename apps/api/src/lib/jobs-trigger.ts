import { safeEqual, sha256Hex } from './crypto';
import { env } from './env';
import { AppError } from './errors';

/**
 * Whether `Authorization: Bearer <JOBS_TRIGGER_SECRET>` came with the request, as an outside scheduler sends it to run
 * the background jobs. Without the setting nothing matches, in every mode (development and demo included), so nothing
 * can run the jobs from outside by default. Both sides are hashed first, so the comparison takes the same time
 * whatever was sent.
 */
export function jobsTriggerSecretMatches(authorization: string | undefined): boolean {
  const secret = env.jobsTriggerSecret;
  if (!secret) return false;
  const given = /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1] ?? '';
  return safeEqual(sha256Hex(given), sha256Hex(secret));
}

/** The same refusal whether or not a secret is configured, so a stranger can't tell an instance with the trigger off. */
export const triggerRefused = () => new AppError('unauthorized', 'Send the job trigger secret as a bearer token');
