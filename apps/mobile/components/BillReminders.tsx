import type { User } from '@hostels/shared';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Switch, Text, View } from 'react-native';
import { Card, ErrorText, H2, P, Row } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { REMINDER_CHANNELS, type ReminderKey, reminderHint, saveReminder } from '@/lib/reminders';
import { theme } from '@/lib/theme';
import { useClearOnLeave } from '@/lib/useClearOnLeave';

const c = theme.colors;

/** Bill reminders by email and by text, saved as each switch moves (the website saves them with the profile form). */
export function BillReminders({ user, onSaved }: { user: User; onSaved: () => Promise<void> }) {
  const [values, setValues] = useState({ emailReminders: user.emailReminders, smsReminders: user.smsReminders });
  const [saving, setSaving] = useState<ReminderKey | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useClearOnLeave(setErr);

  // A refresh of the account (here or after a save) is the truth; a switch mid-save keeps showing where it is going.
  useEffect(() => {
    setValues({ emailReminders: user.emailReminders, smsReminders: user.smsReminders });
  }, [user.emailReminders, user.smsReminders]);

  async function toggle(key: ReminderKey, on: boolean) {
    setSaving(key);
    setErr(null);
    setValues((v) => ({ ...v, [key]: on }));
    try {
      const kept = await saveReminder(api.me.update, key, on);
      setValues((v) => ({ ...v, [key]: kept }));
      await onSaved();
    } catch (e) {
      setValues((v) => ({ ...v, [key]: !on }));
      setErr(errorMessage(e));
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <H2>Bill reminders</H2>
      <P muted>When a new bill is ready and when one is overdue.</P>
      {REMINDER_CHANNELS.map(({ key, label }) => {
        const hint = reminderHint({ ...user, ...values }, key);
        return (
          <View key={key} style={{ gap: theme.spacing.xs }}>
            <Row style={{ justifyContent: 'space-between', minHeight: 44 }}>
              <Text style={{ color: c.text, fontSize: 15, flexShrink: 1 }}>{label}</Text>
              <Row>
                {saving === key && <ActivityIndicator color={c.brand} />}
                <Switch
                  value={values[key]}
                  onValueChange={(on) => toggle(key, on)}
                  // One save at a time, so two quick taps can't finish in the wrong order.
                  disabled={saving !== null}
                  accessibilityLabel={`Bill reminders ${label.toLowerCase()}`}
                  accessibilityState={{ checked: values[key], disabled: saving !== null, busy: saving === key }}
                  trackColor={{ true: c.brand, false: c.border }}
                  thumbColor={c.white}
                />
              </Row>
            </Row>
            {hint && <P muted>{hint}</P>}
          </View>
        );
      })}
      <ErrorText>{err}</ErrorText>
      <P muted>Rent rises, a plan ending and refunds are always sent.</P>
    </Card>
  );
}
