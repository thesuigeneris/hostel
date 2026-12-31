import { INVITE_LINK_DAYS, type InviteKind, inviteMessage, phoneLabel } from '@hostels/shared';
import { whatsappLink } from '@/lib/format';
import { buttonClass, Card, Input } from './ui';

/** The private link an owner just made (PRP-24), ready to send on WhatsApp or copy. */
export function InviteLinkPanel({ kind, hostelName, name, phone, url }: { kind: InviteKind; hostelName: string; name: string; phone: string; url: string }) {
  return (
    <Card className="space-y-3 border-brand bg-brand-soft/40">
      <h2 className="font-semibold">Invite link for {name || phoneLabel(phone)}</h2>
      <p className="text-sm text-ink-soft">
        Send it to them only. It works once, for {INVITE_LINK_DAYS} days, and only for someone signed in with {phoneLabel(phone)}. Making a new link stops this one.
      </p>
      <Input readOnly value={url} aria-label="Invite link" className="font-mono text-xs" />
      <a href={whatsappLink(phone, inviteMessage({ kind, hostelName, url }))} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
        Send on WhatsApp
      </a>
    </Card>
  );
}
