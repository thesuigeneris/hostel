import { inviteToken } from '@hostels/shared';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Button, Card, ErrorText, Field, H2, P } from '@/components/ui';

/** PRP-24: paste the link a hostel sent, to claim a stay or a team place in the app. */
export function InviteCodeCard() {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  function open() {
    const token = inviteToken(text);
    if (!token) return setErr('Paste the whole link the hostel sent you');
    setErr(null);
    setText('');
    router.push(`/join/${token}`);
  }
  return (
    <Card>
      <H2>Have an invite link?</H2>
      <P muted>If a hostel sent you a link to join as a resident or on its team, paste it here.</P>
      <Field label="Invite link" value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} />
      <ErrorText>{err}</ErrorText>
      <Button small variant="secondary" title="Open invite" disabled={!text.trim()} onPress={open} />
    </Card>
  );
}
