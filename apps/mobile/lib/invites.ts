import { type InviteKind, type InviteLink, inviteMessage } from '@hostels/shared';
import { Linking, Share } from 'react-native';
import { whatsappLink } from './owner';

/** Sends an invite link (PRP-24) through the phone's share sheet, or WhatsApp where sharing isn't available; resolves whether it went out. */
export async function shareInvite(kind: InviteKind, hostelName: string, phone: string, link: InviteLink): Promise<boolean> {
  const message = inviteMessage({ kind, hostelName, url: link.url });
  try {
    const result = await Share.share({ message });
    return result?.action !== Share.dismissedAction;
  } catch (e) {
    // Closing the browser's share sheet is the person's choice, not a missing share sheet.
    if (e instanceof Error && e.name === 'AbortError') return false;
    return Linking.openURL(whatsappLink(phone, message)).then(
      () => true,
      () => false,
    );
  }
}
