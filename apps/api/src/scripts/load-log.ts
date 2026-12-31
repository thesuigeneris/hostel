/** What an API server log shows after a load run: answers by status class and every line that needs a look. */
export type LogScan = {
  lines: number;
  requests: number;
  byClass: Record<string, number>;
  serverErrors: string[];
  unexpected: string[];
  devOtpLines: number;
  leaks: string[];
};

/** Lines kept per finding list, so a broken run cannot flood the report. */
const KEEP = 20;

/** Lines the server prints at start-up, before it takes requests. */
const STARTUP = [/^hostels-api listening on /, /^ {2}(payments|msg91|clients|jobs): /, /^Started development server: /];

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const REQUEST_IN = /^<-- [A-Z]+ \S+$/;
const REQUEST_OUT = /^--> [A-Z]+ \S+ (\d{3}) [\d,]+m?s$/;

/** Reads one API log; `secrets` are values that must never appear in it, such as the session tokens a run held. */
export function scanApiLog(text: string, secrets: readonly string[]): LogScan {
  const scan: LogScan = { lines: 0, requests: 0, byClass: {}, serverErrors: [], unexpected: [], devOtpLines: 0, leaks: [] };
  const keep = (list: string[], line: string) => {
    if (list.length < KEEP) list.push(line);
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(ANSI, '');
    if (line.trim() === '') continue;
    scan.lines++;
    if (secrets.some((s) => s.length > 0 && line.includes(s))) keep(scan.leaks, line);
    if (REQUEST_IN.test(line)) continue;
    const out = REQUEST_OUT.exec(line);
    if (out) {
      scan.requests++;
      const statusClass = `${out[1]![0]}xx`;
      scan.byClass[statusClass] = (scan.byClass[statusClass] ?? 0) + 1;
      if (statusClass === '5xx') keep(scan.serverErrors, line);
      continue;
    }
    if (line.startsWith('[otp:stub] ')) {
      scan.devOtpLines++;
      continue;
    }
    if (!STARTUP.some((p) => p.test(line))) keep(scan.unexpected, line);
  }
  return scan;
}

/** Names each way the log failed the run; an empty list means the log is clean. */
export function logProblems(scan: LogScan): string[] {
  const out: string[] = [];
  if (scan.requests === 0) out.push('the API log holds no answered request');
  if (scan.serverErrors.length > 0) out.push(`${scan.byClass['5xx']} requests answered 5xx`);
  if (scan.unexpected.length > 0) out.push(`the API log holds ${scan.unexpected.length} unexpected lines, such as: ${scan.unexpected[0]}`);
  if (scan.leaks.length > 0) out.push(`the API log holds a session token in ${scan.leaks.length} lines`);
  return out;
}
