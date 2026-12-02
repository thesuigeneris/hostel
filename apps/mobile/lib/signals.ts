import type { IssueView, MyResidency, MySignals } from '@hostels/shared';

/**
 * In-app signals (product gap 1b, no push): issues I reported with updates I haven't opened. Counted by the API
 * (`/me/signals`, `unreadUpdates` on each of my issues); these turn them into what the screens show.
 */

/** The My Stay tab badge: issues with something new plus rent reminders not yet seen, or nothing at all. */
export function tabBadge(signals: MySignals | null | undefined): number | undefined {
  const n = (signals?.issuesWithUpdates ?? 0) + (signals?.rentReminders ?? 0);
  return n > 0 ? n : undefined;
}

/** The My Stay tab's spoken label, naming issue updates and rent reminders separately. */
export function tabBadgeLabel(signals: MySignals | null | undefined): string {
  const issues = signals?.issuesWithUpdates ?? 0;
  const rent = signals?.rentReminders ?? 0;
  const news = [
    issues > 0 ? `${issues} ${issues === 1 ? 'issue has' : 'issues have'} new updates` : null,
    rent > 0 ? `${rent} new rent ${rent === 1 ? 'reminder' : 'reminders'}` : null,
  ].filter(Boolean);
  return news.length ? `My Stay, ${news.join(', ')}` : 'My Stay';
}

/** A rent reminder on this stay the resident hasn't acknowledged yet (PRP-22). */
export const hasUnseenRent = (s: Pick<MyResidency, 'rentDue'>) => s.rentDue.some((d) => !d.seen);

/** How many of my issues at one hostel have new updates. */
export function newUpdatesAt(issues: Pick<IssueView, 'hostelId' | 'unreadUpdates'>[], hostelId: string): number {
  return issues.filter((i) => i.hostelId === hostelId && i.unreadUpdates > 0).length;
}

/** "1 new update", "3 new updates"; null when there are none. */
export function newUpdatesLabel(n: number): string | null {
  return n > 0 ? `${n} new ${n === 1 ? 'update' : 'updates'}` : null;
}
