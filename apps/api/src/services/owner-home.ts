import type { OwnerHomeHostel, User } from '@hostels/shared';
import { loggable } from '../lib/db-errors';
import { ownerInsights } from './insights';
import { ownerHostelDetail, ownerHostels } from './listings';

/** The owner's hostels, oldest first, each with its detail and insights, so the home screens load in one request. */
export async function ownerHome(user: User): Promise<OwnerHomeHostel[]> {
  const hostels = await ownerHostels(user);
  return Promise.all(
    hostels.map(async (hostel) => {
      const [detail, insights] = await Promise.allSettled([ownerHostelDetail(user, hostel.id), ownerInsights(user, hostel.id)]);
      // A part that fails is logged and returned as null, so one hostel never blanks the whole home screen.
      for (const part of [detail, insights]) if (part.status === 'rejected') console.error(`[owner-home] ${hostel.id} failed to load`, loggable(part.reason));
      return {
        hostel,
        detail: detail.status === 'fulfilled' ? detail.value : null,
        insights: insights.status === 'fulfilled' ? insights.value : null,
      };
    }),
  );
}
