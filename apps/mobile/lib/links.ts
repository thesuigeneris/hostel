import { Linking } from 'react-native';

/** Opens a phone, WhatsApp, UPI or web link, and reports one the phone cannot open instead of doing nothing. */
export async function openLink(url: string, onFail: (message: string) => void, what: string) {
  try {
    await Linking.openURL(url);
  } catch {
    onFail(`Couldn't open ${what} on this phone.`);
  }
}
