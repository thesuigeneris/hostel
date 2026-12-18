import { ApiError, dateLabel, timeAgo, titleCase } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, ErrorText, Field, H1, H2, P, Row, Screen, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { MOVE_LABEL, OWNER_NEXT } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function OwnerIssueScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Issue' }} />
      <OwnerIssue />
    </RoleGate>
  );
}

/** The owner's side of an issue: move it forward (acknowledge, start work, resolve) with an optional note. */
function OwnerIssue() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useLoad(() => api.resident.issue(id), [id]);
  const a = useAction();
  const [message, setMessage] = useState('');
  const gate = whileLoading(s);
  if (gate) return gate;
  const issue = s.data!;
  const moves = OWNER_NEXT[issue.status];

  const send = (status?: (typeof moves)[number]) =>
    a.run(status ?? 'comment', async () => {
      try {
        // `from`: the status this screen showed, so a double tap or someone else's change in between moves it once.
        s.setData(await api.resident.updateIssue(id, { status, from: status ? issue.status : undefined, message: message.trim() || undefined }));
        setMessage('');
      } catch (e) {
        // Someone else moved it meanwhile: show where it stands now, so the next tap starts from there.
        if (e instanceof ApiError && e.status === 409) await s.reload();
        throw e;
      }
    }, status ? `Moved to ${status.replace(/_/g, ' ')}` : 'Comment added');

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <Stack.Screen options={{ title: titleCase(issue.category) }} />
      <Row style={{ justifyContent: 'space-between' }}>
        <StatusBadge status={issue.status} />
        {issue.needsResponse && <Badge label="Waiting on you" tone="red" />}
      </Row>
      <H1>{issue.title}</H1>
      <P muted>{titleCase(issue.category)} · reported by {issue.reporter?.name ?? 'a resident'} on {dateLabel(issue.createdAt)} · {issue.upvotes} me-too</P>
      {issue.description ? <P>{issue.description}</P> : null}
      {issue.photoUrl ? <Image source={{ uri: issue.photoUrl }} style={{ height: 220, borderRadius: theme.radius.md }} accessibilityLabel={issue.title} /> : null}
      <ErrorText>{a.error ?? s.error}</ErrorText>

      {issue.status !== 'closed' && (
        <Card>
          <Field label={moves.length ? 'Note to the resident (optional)' : 'Add a comment'} value={message} onChangeText={setMessage} multiline maxLength={1000} placeholder="Plumber is coming at 4 pm" />
          <Row>
            {moves.map((m) => <Button key={m} small title={MOVE_LABEL[m]} variant={m === 'resolved' ? 'primary' : 'secondary'} busy={a.busy === m} onPress={() => send(m)} />)}
            <Button small variant="ghost" title="Comment only" disabled={!message.trim()} busy={a.busy === 'comment'} onPress={() => send()} />
          </Row>
          {issue.status === 'resolved' && <P muted>Waiting for the resident to confirm. It closes on its own after 7 days.</P>}
        </Card>
      )}

      <H2>Updates</H2>
      {issue.updates.length === 0 ? <P muted>No updates yet.</P> : issue.updates.map((u) => (
        <Card key={u.id}>
          <Row>
            <Text style={{ fontWeight: '600', color: u.byOwner ? theme.colors.brand : theme.colors.text }}>{u.author}</Text>
            {u.toStatus && <StatusBadge status={u.toStatus} />}
            <P muted>{timeAgo(u.createdAt)}</P>
          </Row>
          {u.message ? <P>{u.message}</P> : null}
        </Card>
      ))}
    </Screen>
  );
}
