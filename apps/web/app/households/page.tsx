import { HOUSEHOLD_KIND_LABEL, HOUSEHOLD_KINDS } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Card, Empty, Field, Flash, Input, PageHeader, Select } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { rupees } from '@/lib/format';
import { answerInviteAction, createHouseholdAction } from './actions';

export const metadata: Metadata = { title: 'Shared home', robots: { index: false } };

type Props = { searchParams: Promise<{ error?: string; ok?: string }> };

/** What a balance means for me, in words. */
function balanceLine(rent: number, expenses: number) {
  const total = rent + expenses;
  if (total === 0) return 'All settled';
  return total > 0 ? `You're owed ${rupees(total)}` : `You owe ${rupees(-total)}`;
}

/** Shared homes (PRP-15): who paid what and who owes whom. Records only; money moves in people's own UPI apps. */
export default async function HouseholdsPage({ searchParams }: Props) {
  const q = await searchParams;
  await requireUser('/households');
  const { households, invites } = await (await api()).households.mine();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader title="Shared home" subtitle="Rent, groceries and bills you share: who paid, and who owes whom." />
      <Flash error={q.error} ok={q.ok} />

      {invites.length > 0 && (
        <section aria-labelledby="invites" className="mb-8">
          <h2 id="invites" className="mb-3 text-lg font-semibold">Invites</h2>
          <div className="space-y-3">
            {invites.map((i) => (
              <Card key={i.memberId} className="flex flex-wrap items-center justify-between gap-3">
                <p>
                  <span className="font-medium">{i.invitedBy}</span> invited you to <span className="font-medium">{i.name}</span> ({HOUSEHOLD_KIND_LABEL[i.kind].toLowerCase()})
                </p>
                <div className="flex gap-2">
                  <form action={answerInviteAction}>
                    <input type="hidden" name="memberId" value={i.memberId} />
                    <input type="hidden" name="answer" value="accept" />
                    <SubmitButton size="sm">Join {i.name}</SubmitButton>
                  </form>
                  <form action={answerInviteAction}>
                    <input type="hidden" name="memberId" value={i.memberId} />
                    <input type="hidden" name="answer" value="decline" />
                    <SubmitButton size="sm" variant="ghost">Decline</SubmitButton>
                  </form>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="mine" className="mb-8">
        <h2 id="mine" className="mb-3 text-lg font-semibold">Your homes</h2>
        {households.length === 0 ? (
          <Empty title="No shared home yet">Start one below, then invite the people you live with by their phone number.</Empty>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {households.map((h) => (
              <Card key={h.id}>
                <Link href={`/households/${h.id}`} className="font-medium">{h.name}</Link>
                <p className="mt-1 text-sm text-ink-soft">{HOUSEHOLD_KIND_LABEL[h.kind]} · {h.members} {h.members === 1 ? 'person' : 'people'}</p>
                <p className="mt-2 text-sm font-medium">{balanceLine(h.myBalance.rent, h.myBalance.expenses)}</p>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Card className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Looking for someone to share with? Find people whose area, budget and habits fit yours.</p>
        <Link href="/roommates" className="text-sm font-medium">Find a roommate</Link>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Start a shared home</h2>
        <p className="mt-1 text-sm text-ink-soft">A flat, a shared room, or your family. Hostels only keeps the record: you pay each other in your own UPI apps.</p>
        <form action={createHouseholdAction} className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <Field label="Name">
            <Input name="name" required maxLength={60} placeholder="Flat 302, Madhapur" />
          </Field>
          <Field label="Kind">
            <Select name="kind" defaultValue="flat">
              {HOUSEHOLD_KINDS.map((k) => <option key={k} value={k}>{HOUSEHOLD_KIND_LABEL[k]}</option>)}
            </Select>
          </Field>
          <SubmitButton>Create</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
