import { SubmitButton } from '@/components/SubmitButton';
import { Empty, Flash, PageHeader, Table, Td } from '@/components/ui';
import { api, requireAdmin } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { dismissAction, hideAction } from './actions';

type Props = { searchParams: Promise<{ error?: string; ok?: string }> };

/** Open reports about roommate profiles (PRP-16). The admin sees the full name, to act on it. */
export default async function AdminRoommates({ searchParams }: Props) {
  await requireAdmin('/admin/roommates');
  const q = await searchParams;
  const reports = await (await api()).admin.roommateReports();
  return (
    <>
      <PageHeader title="Roommate reports" subtitle="People reported from roommate search. Hiding a profile takes it off everyone’s list." />
      <Flash error={q.error} ok={q.ok} />
      {reports.length === 0 ? (
        <Empty title="No open reports" />
      ) : (
        <Table head={['Reported', 'Profile', 'Reason', '']}>
          {reports.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap">{timeAgo(r.createdAt)}</Td>
              <Td>
                <p className="font-medium">{r.profile.name}</p>
                {r.profile.note && <p className="text-sm text-ink-soft">{r.profile.note}</p>}
              </Td>
              <Td className="[overflow-wrap:anywhere]">{r.reason}</Td>
              <Td>
                <div className="flex gap-2">
                  <form action={hideAction}>
                    <input type="hidden" name="reportId" value={r.id} />
                    <SubmitButton size="sm" variant="danger" aria-label={`Hide ${r.profile.name}`}>Hide profile</SubmitButton>
                  </form>
                  <form action={dismissAction}>
                    <input type="hidden" name="reportId" value={r.id} />
                    <SubmitButton size="sm" variant="ghost" aria-label={`Dismiss the report about ${r.profile.name}`}>Dismiss</SubmitButton>
                  </form>
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
