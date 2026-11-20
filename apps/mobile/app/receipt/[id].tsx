import { dateLabel, PAYMENT_MODE_LABEL, phoneLabel, rupees } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { whileLoading } from '@/components/owner/parts';
import { Card, H1, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

/** A receipt for one of my paid bills (PRP-14). Not a tax invoice. */
export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useLoad(() => api.me.receipt(id), [id]);
  const gate = whileLoading(s);
  return (
    <>
      <Stack.Screen options={{ title: 'Receipt' }} />
      {gate ?? <ReceiptBody r={s.data!} />}
    </>
  );
}

function ReceiptBody({ r }: { r: Awaited<ReturnType<typeof api.me.receipt>> }) {
  const strong = { fontWeight: '700' as const, color: theme.colors.text };
  return (
    <Screen>
      <H1>Payment receipt</H1>
      <P muted>Paid through Hostels. Not a tax invoice.</P>
      {!r.real && <Notice>Not a real payment: this bill was marked paid in {PAYMENT_MODE_LABEL[r.paymentMode].toLowerCase()} mode, so no money changed hands.</Notice>}
      <Card>
        <P>For {r.hostel.name}, {r.hostel.address || r.hostel.area}, {r.hostel.city}</P>
        <P>Period {dateLabel(r.period.start)} – {dateLabel(r.period.end)}</P>
        <P>Paid by {r.payer.name || '—'} · {phoneLabel(r.payer.phone)}</P>
        <P>Paid on {dateLabel(r.paidAt)}</P>
        <P muted>Payment reference {r.paymentRef ?? '—'} · bill {r.invoiceId}</P>
      </Card>
      <Card>
        {r.lines.map((l) => (
          <Row key={l.label} style={{ justifyContent: 'space-between' }}>
            <P>{l.label}</P>
            <P>{l.amount < 0 ? `−${rupees(-l.amount)}` : rupees(l.amount)}</P>
          </Row>
        ))}
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={strong}>Total paid</Text>
          <Text style={strong}>{rupees(r.total)}</Text>
        </Row>
      </Card>
    </Screen>
  );
}
