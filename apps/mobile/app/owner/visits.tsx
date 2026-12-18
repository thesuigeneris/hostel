import {
  dateLabel,
  istDate,
  type OwnerVisit,
  timeAgo,
  titleCase,
  VISIT_ACTION_LABEL,
  VISIT_NEXT,
  VISIT_NOTE_MAX,
  VISIT_OUTCOME_LABEL,
  VISIT_OUTCOMES,
  VISIT_STATUSES,
  type VisitOutcome,
  type VisitStatus,
} from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Text } from 'react-native';
import { DateChips } from '@/components/DateChips';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Empty, ErrorText, Field, Loading, Notice, P, Row, Screen, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { openLink } from '@/lib/links';
import { phoneLink, whatsappLink } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

type Filter = VisitStatus | 'all' | 'due';
type Run = ReturnType<typeof useAction>;

export default function VisitsScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Visit requests' }} />
      <Visits />
    </RoleGate>
  );
}

function Visits() {
  const [filter, setFilter] = useState<Filter>('all');
  const s = useLoad(async () => {
    const status = filter === 'all' || filter === 'due' ? undefined : filter;
    const [visits, summary] = await Promise.all([api.owner.visits(status, { due: filter === 'due' }), api.owner.visitSummary()]);
    return { visits, summary, filter };
  }, [filter]);
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const { visits, summary } = s.data!;
  // Cards from the previous chip stay off screen until the chosen chip's list arrives.
  const current = s.data!.filter === filter;
  const options = [
    { value: 'all' as Filter, label: 'All' },
    ...VISIT_STATUSES.map((v) => ({ value: v as Filter, label: titleCase(v) })),
    { value: 'due' as Filter, label: `Call back today (${summary.due})` },
  ];

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <P muted>Call or WhatsApp back quickly; most tenants decide within a day. A closed request stays closed; the seeker can send a new one.</P>
      <P muted>
        Last 90 days: {summary.received} {summary.received === 1 ? 'enquiry' : 'enquiries'}, {summary.joined} joined
        {summary.received > 0 ? ` (${Math.round((summary.joined / summary.received) * 100)}%)` : ''}.
      </P>
      <Choice value={filter} options={options} onChange={setFilter} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      {!current ? (
        <Loading />
      ) : visits.length === 0 ? (
        <Empty title={filter === 'due' ? 'No call-backs due' : filter === 'all' ? 'No visit requests yet' : `No ${filter} requests`}>
          {filter === 'all' ? 'Requests appear here when seekers ask to see your hostel.' : 'Choose All to see every request.'}
        </Empty>
      ) : (
        visits.map((v) => <Enquiry key={v.id} v={v} a={a} reload={s.reload} />)
      )}
    </Screen>
  );
}

function Enquiry({ v, a, reload }: { v: OwnerVisit; a: Run; reload: () => unknown }) {
  const today = istDate();
  const open = v.status !== 'closed';
  const who = v.visitor.name || 'Someone';
  const [note, setNote] = useState(v.note);
  const [followUpOn, setFollowUpOn] = useState<string | null>(v.followUpOn);
  const [outcome, setOutcome] = useState<VisitOutcome | null>(v.outcome);
  const act = (key: string, fn: () => Promise<unknown>, done: string) =>
    a.run(`${v.id}-${key}`, async () => { await fn(); await reload(); }, done);
  const busy = (key: string) => a.busy === `${v.id}-${key}`;
  const overdue = open && v.followUpOn !== null && v.followUpOn <= today;

  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '600', color: theme.colors.text, flex: 1 }}>{who} wants to visit {v.hostelName}</Text>
        <StatusBadge status={v.status} />
      </Row>
      <P muted>On {dateLabel(v.preferredDate)} · asked {timeAgo(v.createdAt)}{v.message ? ` · “${v.message}”` : ''}</P>
      <Row>
        {v.outcome ? <Badge label={VISIT_OUTCOME_LABEL[v.outcome]} tone={v.outcome === 'joined' ? 'green' : 'gray'} /> : null}
        {open && v.followUpOn ? <Badge label={`Call back ${dateLabel(v.followUpOn)}`} tone={overdue ? 'red' : 'food'} /> : null}
      </Row>
      {open && (
        <Row>
          <Button small variant="secondary" title={`Call +91 ${v.visitor.phone}`} onPress={() => openLink(phoneLink(v.visitor.phone), a.setError, 'the phone app')} />
          <Button small variant="secondary" title="WhatsApp" onPress={() => openLink(whatsappLink(v.visitor.phone, `Hi ${v.visitor.name}, this is ${v.hostelName} about your visit.`), a.setError, 'WhatsApp')} />
        </Row>
      )}

      <Field label={`Note about ${who}`} hint="Only you see this. The seeker does not." multiline maxLength={VISIT_NOTE_MAX} value={note} onChangeText={setNote} />
      {open &&
        (v.followUps ? (
          <>
            <DateChips label="Call back on" from={today} value={followUpOn ?? ''} onChange={setFollowUpOn} days={30} />
            {followUpOn ? <Button small variant="ghost" title="No call-back" onPress={() => setFollowUpOn(null)} /> : null}
          </>
        ) : (
          <Button small variant="ghost" title="Call-back dates come with Pro" onPress={() => router.push(`/owner/hostels/${v.hostelId}/plan`)} />
        ))}
      <Button
        small
        variant="secondary"
        title="Save note"
        label={`Save the note about ${who}`}
        busy={busy('note')}
        onPress={() =>
          act('note', () => api.owner.setVisitFollowUp(v.id, { note: note.trim(), followUpOn: open ? followUpOn : null }), open && followUpOn ? `Saved. Call back on ${dateLabel(followUpOn)}.` : 'Note saved')
        }
      />

      {v.followUps && (open || !v.outcome) && (
        <Choice label="How did it end?" value={outcome} options={VISIT_OUTCOMES.map((o) => ({ value: o, label: VISIT_OUTCOME_LABEL[o] }))} onChange={setOutcome} />
      )}
      <Row>
        {VISIT_NEXT[v.status].map((st) => (
          <Button
            key={st}
            small
            title={VISIT_ACTION_LABEL[st]}
            variant={st === 'contacted' ? 'primary' : 'ghost'}
            busy={busy(st)}
            onPress={async () => {
              if (st === 'closed' && !(await confirm(`Close ${who}'s request? A closed request stays closed; they can send a new one.`, 'Close'))) return;
              await act(
                st,
                async () => {
                  // A note or call-back typed before the status change is kept, not dropped with the card.
                  if (note.trim() !== v.note.trim() || followUpOn !== v.followUpOn) await api.owner.setVisitFollowUp(v.id, { note: note.trim(), followUpOn: st === 'closed' ? null : followUpOn });
                  await api.owner.setVisit(v.id, st, st === 'closed' ? (outcome ?? undefined) : undefined);
                },
                st === 'contacted' ? 'Marked as contacted' : 'Request closed',
              );
            }}
          />
        ))}
        {!open && v.followUps && !v.outcome && (
          <Button small variant="secondary" title="Save result" disabled={!outcome} busy={busy('result')} onPress={() => act('result', () => api.owner.setVisit(v.id, 'closed', outcome ?? undefined), 'Result saved')} />
        )}
      </Row>
    </Card>
  );
}
