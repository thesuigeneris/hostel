import { AUDIT_ACTIONS, type AuditAction, type AuditEvent, timeAgo, titleCase } from '@hostels/shared';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { whileLoading } from '@/components/owner/parts';
import { Button, Card, Chip, Empty, ErrorText, Field, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

const PAGE = 50;
const actionLabel = (a: AuditAction) => titleCase(a.replace('.', ' '));

export default function AdminAuditScreen() {
  return (
    <RoleGate need="admin">
      <Stack.Screen options={{ title: 'Audit log' }} />
      <AdminAudit />
    </RoleGate>
  );
}

function AdminAudit() {
  const [action, setAction] = useState<AuditAction | undefined>(undefined);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState(false);
  const [older, setOlder] = useState<AuditEvent[]>([]);
  const [more, setMore] = useState<{ busy: boolean; done: boolean; error: string | null }>({ busy: false, done: false, error: null });
  const s = useLoad(async () => {
    setOlder([]);
    setMore({ busy: false, done: false, error: null });
    return api.admin.audit({ action, q: q || undefined, limit: PAGE });
  }, [action, q]);
  const gate = whileLoading(s);
  if (gate) return gate;
  const events = [...s.data!, ...older];

  async function loadOlder() {
    const before = events.at(-1)?.createdAt;
    if (!before) return;
    setMore({ busy: true, done: false, error: null });
    try {
      const page = await api.admin.audit({ action, q: q || undefined, before, limit: PAGE });
      setOlder((o) => [...o, ...page]);
      setMore({ busy: false, done: page.length < PAGE, error: null });
    } catch {
      setMore({ busy: false, done: false, error: 'Could not load older entries. Try again.' });
    }
  }

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <P muted>Every approval, verification, fee change, payout, moderation, waived bill and hostel team action, with who did it.</P>
      <ErrorText>{s.error}</ErrorText>
      <Field label="Search" value={text} onChangeText={setText} placeholder="Text, id or admin name" returnKeyType="search" onSubmitEditing={() => setQ(text.trim())} maxLength={80} />
      <Row>
        <Button small variant="secondary" title="Search" onPress={() => setQ(text.trim())} />
        <Button small variant="ghost" title={action ? `Action: ${actionLabel(action)}` : 'Filter by action'} onPress={() => setPicking(!picking)} />
        {(action || q) && (
          <Button small variant="ghost" title="Clear" onPress={() => { setAction(undefined); setText(''); setQ(''); }} />
        )}
      </Row>
      {picking && (
        <Row>
          <Chip label="All actions" active={!action} onPress={() => { setAction(undefined); setPicking(false); }} />
          {AUDIT_ACTIONS.map((a) => (
            <Chip key={a} label={actionLabel(a)} active={a === action} onPress={() => { setAction(a); setPicking(false); }} />
          ))}
        </Row>
      )}
      {events.length === 0 ? <Empty title="Nothing logged yet" /> : events.map((e) => <AuditCard key={e.id} e={e} />)}
      <ErrorText>{more.error}</ErrorText>
      {events.length >= PAGE && !more.done && <Button small variant="secondary" title="Older entries" busy={more.busy} onPress={loadOlder} />}
    </Screen>
  );
}

function AuditCard({ e }: { e: AuditEvent }) {
  return (
    <Card>
      <Text style={{ fontWeight: '700', color: theme.colors.text }}>{actionLabel(e.action)}</Text>
      <P>{e.summary}</P>
      <P muted>
        {e.actor ? `${e.actor.name || 'Admin'} · +91 ${e.actor.phone}` : 'System'} · {timeAgo(e.createdAt)}
      </P>
      <P muted>{e.targetType} {e.targetId}</P>
    </Card>
  );
}
