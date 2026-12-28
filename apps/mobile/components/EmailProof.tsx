import { emailProofStatus, type User } from '@hostels/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, ErrorText, Field, Notice, P, Row } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

/**
 * Whether mail can go to the saved address, and the way to confirm it: a code mailed there, entered here. Mail goes
 * only to a confirmed address, so a mistyped one never receives someone's bills.
 */
export function EmailProof({ user, onProved }: { user: Pick<User, 'email' | 'emailVerified' | 'isDemo'>; onProved: () => unknown }) {
  const status = emailProofStatus(user);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    setErr(null);
    try {
      const r = await api.me.sendEmailCode();
      setSent(`Code sent to ${user.email}. It works for 15 minutes.${r.devCode ? ` Dev code: ${r.devCode}` : ''}`);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  async function confirmCode() {
    setErr(null);
    try {
      await api.me.verifyEmail({ code: code.trim() });
      setCode('');
      setSent(null);
      await onProved();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Row>
        <P>Email</P>
        <Badge label={status.label} tone={status.state === 'proved' ? 'green' : status.state === 'unproved' ? 'food' : 'gray'} />
      </Row>
      <P muted>{status.hint}</P>
      {status.canSendCode && !user.isDemo && (
        <>
          <Notice>{sent}</Notice>
          <Button small variant="secondary" title={sent ? 'Send a new code' : 'Send code'} onPress={send} />
          {sent && (
            <>
              <Field label="Code from the email" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" />
              <Button small title="Confirm" onPress={confirmCode} disabled={!/^\d{6}$/.test(code.trim())} />
            </>
          )}
          <ErrorText>{err}</ErrorText>
        </>
      )}
    </View>
  );
}
