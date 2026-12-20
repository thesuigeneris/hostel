/** Query parameters whose values grant access on their own, so the request log never prints them. */
const SECRET_QUERY_KEYS = ['sig'] as const;

/** Masks invite link tokens and signed link signatures in one request log line. */
export function redactRequestLine(line: string): string {
  let out = line.replace(/ \/invites\/[^/?\s]+/g, ' /invites/[redacted]');
  for (const key of SECRET_QUERY_KEYS) out = out.replace(new RegExp(`([?&]${key}=)[^&\\s]*`, 'g'), '$1[redacted]');
  return out;
}
