/**
 * A development code to show next to "Code sent" (the API returns it only where nothing is really sent). It arrives in
 * the page address, which anyone can write in a link, so it is shown only outside production and only when it is a
 * six-digit code: never words of a link sender's choosing.
 */
export function shownDevCode(value: string | undefined, nodeEnv = process.env.NODE_ENV): string | undefined {
  if (nodeEnv === 'production' || !value || !/^\d{6}$/.test(value)) return undefined;
  return value;
}
