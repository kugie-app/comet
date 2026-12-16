/**
 * The same rule as the Rust side (`diag::scrub`), applied to everything a crash report from the
 * UI could carry:
 * - email addresses become `<email>`;
 * - a URL keeps only its scheme and host;
 * - a home folder becomes `/Users/<user>`;
 * - IP addresses become `<ip>`, phone numbers `<phone>`, runs of 6+ digits `<number>`;
 * - quoted text becomes `"…"`: error messages quote the data they choked on (a JSON snippet,
 *   a header value), and that data can be mail. Short single-quoted names (`'id'`) stay.
 */
const URL_RE = /\b(https?|wss?):\/\/([^\s/?#"'<>]+)([^\s"'<>]*)/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const HOME_RE = /(\/Users|\/home)\/[^/\s:]+/g;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const QUOTED_RE = /"[^"\n]*"|`[^`\n]*`|'[^'\n]{25,}'/g;
const PHONE_RE = /\+\d[\d\s-]{7,}\d/g;
const DIGITS_RE = /\b\d{6,}\b/g;

export function scrub(text: string): string {
  return text
    .replace(URL_RE, (_m, scheme: string, host: string, rest: string) => `${scheme}://${host.split("@").pop()}${rest ? "/…" : ""}`)
    .replace(EMAIL_RE, "<email>")
    .replace(HOME_RE, "$1/<user>")
    .replace(IPV4_RE, "<ip>")
    .replace(QUOTED_RE, (q) => `${q[0]}…${q[0]}`)
    .replace(PHONE_RE, "<phone>")
    .replace(DIGITS_RE, "<number>");
}
