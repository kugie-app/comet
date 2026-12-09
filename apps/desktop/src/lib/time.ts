import { FIXTURE_NOW } from "../fixtures/mail";
import { inTauri } from "./ipc";

/** The current time; fixed in fixture mode so screenshots are repeatable. */
export function now(): number {
  return inTauri ? Date.now() : FIXTURE_NOW;
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Row time: "9:41" today, "Mon" this week, "8 Dec" this year, "8 Dec 2025" before. */
export function rowTime(ms: number, nowMs = now()): string {
  const d = new Date(ms);
  const n = new Date(nowMs);
  if (sameDay(d, n)) return d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
  if (nowMs - ms < 6 * 86_400_000 && ms < nowMs) return d.toLocaleDateString("en-GB", { weekday: "short" });
  if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Message header time: "Today, 9:41", "Fri, 16:20", "8 Dec, 16:20". */
export function messageTime(ms: number, nowMs = now()): string {
  const d = new Date(ms);
  const n = new Date(nowMs);
  const t = d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, n)) return `Today, ${t}`;
  if (nowMs - ms < 6 * 86_400_000) return `${d.toLocaleDateString("en-GB", { weekday: "short" })}, ${t}`;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${t}`;
}

/** "Tuesday, 8 December" */
export function longDate(ms = now()): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString("en-GB", { weekday: "long" })}, ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
}

/** "just now", "4 min ago", "2 h ago" */
export function ago(ms: number | null, nowMs = now()): string {
  if (!ms) return "not yet";
  const s = Math.max(0, (nowMs - ms) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} d ago`;
}

/** Gutter day: "Today", "Mon" this week, "8 Dec" this year, "8 Dec 2025" before. */
export function dayLabel(ms: number, nowMs = now()): string {
  const d = new Date(ms);
  const n = new Date(nowMs);
  if (sameDay(d, n)) return "Today";
  if (nowMs - ms < 6 * 86_400_000 && ms < nowMs) return d.toLocaleDateString("en-GB", { weekday: "short" });
  if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** The day for each row of a newest-first list, only on the first row of each day. */
export function dayLabels(dates: number[], nowMs = now()): (string | undefined)[] {
  return dates.map((ms, i) => {
    const label = dayLabel(ms, nowMs);
    return i > 0 && dayLabel(dates[i - 1] as number, nowMs) === label ? undefined : label;
  });
}
