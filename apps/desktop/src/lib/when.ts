/** Time presets shared by Send later and Remind me. All in local time. */

export type Preset = { id: string; label: string; at: number };

function at(base: Date, days: number, hour: number): number {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

export function presets(nowMs: number): Preset[] {
  const now = new Date(nowMs);
  const out: Preset[] = [];
  if (now.getHours() < 17) out.push({ id: "today", label: "Later today", at: at(now, 0, 18) });
  out.push({ id: "tomorrow", label: "Tomorrow morning", at: at(now, 1, 8) });
  // Monday after this one if today is a weekday, otherwise the coming Monday.
  const dow = now.getDay();
  const toMonday = ((8 - dow) % 7) || 7;
  if (toMonday > 1) out.push({ id: "monday", label: "Monday morning", at: at(now, toMonday, 8) });
  out.push({ id: "week", label: "Next week", at: at(now, 7, 8) });
  return out;
}

/** "Tue 9 Dec, 08:00" */
export function whenLabel(ms: number, nowMs: number): string {
  const d = new Date(ms);
  const n = new Date(nowMs);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === n.toDateString()) return `today, ${time}`;
  const tomorrow = new Date(n);
  tomorrow.setDate(n.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `tomorrow, ${time}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

/** The value for an `<input type="datetime-local">`. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
