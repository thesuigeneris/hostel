/** Query parameters whose values grant access on their own, so the request log never prints them. */
const SECRET_QUERY_KEYS = ['sig'] as const;

/** Masks invite link tokens and signed link signatures in one request log line. */
export function redactRequestLine(line: string): string {
  let out = line.replace(/ \/invites\/[^/?\s]+/g, ' /invites/[redacted]');
  for (const key of SECRET_QUERY_KEYS) out = out.replace(new RegExp(`([?&]${key}=)[^&\\s]*`, 'g'), '$1[redacted]');
  return out;
}

/** A phone number as the log may show it: the last two digits only. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length <= 2 ? '**' : `${'*'.repeat(digits.length - 2)}${digits.slice(-2)}`;
}

/** An email address as the log may show it: the first letter and the domain's last part, e.g. `a***@***.example`. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const tld = email.slice(at + 1).split('.').pop() ?? '';
  return `${email[0]}***@***.${tld}`;
}

/**
 * A provider's error as it may be stored or logged: email addresses and runs of six or more digits (phone numbers,
 * account numbers) masked, line breaks flattened, and cut to 300 characters so a provider echoing the message body
 * can't leak much of it.
 */
export function redactProviderError(message: string): string {
  return message
    .replace(/[^\s@<>"',;()]+@[^\s@<>"',;()]+\.[^\s@<>"',;()]+/g, (m) => maskEmail(m))
    .replace(/\d{6,}/g, (m) => maskPhone(m))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}
