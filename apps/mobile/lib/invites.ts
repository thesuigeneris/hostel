import { type InviteKind, type InviteLink, inviteMessage } from '@hostels/shared';
import { Linking, Share } from 'react-native';
import { whatsappLink } from './owner';

/** Sends an invite link (PRP-24) through the phone's share sheet, or WhatsApp where sharing isn't available. */
export async function shareInvite(kind: InviteKind, hostelName: string, phone: string, link: InviteLink) {
  const message = inviteMessage({ kind, hostelName, url: link.url });
  try {
    await Share.share({ message });
  } catch {
    await Linking.openURL(whatsappLink(phone, message));
  }
}
