/**
 * Crash reports from the UI, only when the user said yes and the build has a DSN (release
 * builds; forks and local builds have none). Sentry's defaults record clicks, console output,
 * network requests and page URLs, so all of them are off: a report is the error, its stack, the
 * Comet version and Comet's own diagnostics lines, scrubbed like the log.
 */
import type { ErrorEvent, EventHint } from "@sentry/react";
import { setDiagSink } from "./diag";
import { scrub } from "./scrub";

export const CONSENT_KEY = "diagnostics.crash_reports";
const DSN: string | undefined = import.meta.env.VITE_SENTRY_DSN;

/** True when this build can send reports at all. */
export const crashReportsAvailable = !!DSN;

/** Diagnostics events that mean Comet stopped responding: reported as warnings, grouped by kind. */
const HANGS = new Set(["ipc_pending", "ui_thread_stall", "shortcut_blocked"]);
/**
 * A UI stall is logged from 1 s, but only one a person would notice as a freeze is reported:
 * a timer a second late is often macOS throttling a window in the background, not a hang.
 */
const REPORT_FROM_MS: Record<string, number> = { ui_thread_stall: 3_000 };

/** Whether a diagnostics line is a freeze worth a report (rate limits aside). */
export function isReportableHang(event: string, text: string): boolean {
  if (!HANGS.has(event)) return false;
  if (event === "ipc_pending" && LONG_WAITS.has(/\bcmd=(\w+)/.exec(text)?.[1] ?? "")) return false;
  const min = REPORT_FROM_MS[event];
  if (min === undefined) return true;
  const ms = Number(/\bms=(\d+)/.exec(text)?.[1] ?? 0);
  return ms >= min;
}
/**
 * Calls that wait on Gmail or on the person signing in, for minutes if need be. Slow ones are
 * logged, but they say nothing about Comet being stuck.
 */
const LONG_WAITS = new Set(["sync_now", "account_connect"]);
const lastHang = new Map<string, number>();

/** Removes what could point at a person, and scrubs every text field. */
export function scrubEvent<E extends ErrorEvent>(e: E, _hint?: EventHint): E {
  delete e.request;
  delete e.user;
  delete e.server_name;
  delete e.extra;
  if (e.message) e.message = scrub(e.message);
  if (e.logentry?.message) e.logentry = { message: scrub(e.logentry.message) };
  for (const x of e.exception?.values ?? []) {
    if (x.value) x.value = scrub(x.value);
    for (const f of x.stacktrace?.frames ?? []) {
      if (f.filename) f.filename = scrub(f.filename);
      if (f.abs_path) f.abs_path = scrub(f.abs_path);
      delete f.vars;
      delete f.context_line;
      delete f.pre_context;
      delete f.post_context;
    }
  }
  // Only the component stack we attach ourselves; nothing about the browser or the page.
  e.contexts = e.contexts?.react ? { react: e.contexts.react } : undefined;
  delete e.transaction;
  for (const b of e.breadcrumbs ?? []) {
    if (b.message) b.message = scrub(b.message);
    delete b.data;
  }
  return e;
}

/** Starts reporting if `consent` is "on". Call once, at launch: a change applies on the next one. */
export async function startCrashReports(consent: string | null, version: string): Promise<boolean> {
  if (consent !== "on" || !DSN) return false;
  const Sentry = await import("@sentry/react");
  Sentry.init({
    dsn: DSN,
    release: `comet@${version}`,
    environment: import.meta.env.DEV ? "development" : "production",
    // Collect nothing about the user or requests; `beforeSend` scrubs whatever is left.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, genAI: { inputs: false, outputs: false } },
    defaultIntegrations: false,
    integrations: [Sentry.globalHandlersIntegration(), Sentry.linkedErrorsIntegration(), Sentry.dedupeIntegration()],
    maxBreadcrumbs: 50,
    beforeSend: (e, hint) => scrubEvent(e, hint),
    beforeBreadcrumb: (b) => (b.category === "diag" && b.message ? { ...b, message: scrub(b.message), data: undefined } : null),
  });
  setDiagSink((level, event, text) => {
    if (level === "debug") return;
    Sentry.addBreadcrumb({ category: "diag", level: level === "warn" ? "warning" : level, message: text });
    if (!isReportableHang(event, text)) return;
    const now = Date.now();
    if (now - (lastHang.get(event) ?? 0) < 10 * 60_000) return;
    lastHang.set(event, now);
    Sentry.withScope((scope) => {
      scope.setFingerprint(["hang", event]);
      scope.setTag("hang", event);
      // An error named "Hang" so the issue reads "Hang: ui_thread_stall ms=3400", not "callback".
      const hang = new Error(text);
      hang.name = "Hang";
      Sentry.captureException(hang, { level: "warning" });
    });
  });
  return true;
}

/** "Send a test report": one error from the UI, carrying an address that must arrive masked. */
export async function sendTestReport(): Promise<boolean> {
  if (!DSN) return false;
  const Sentry = await import("@sentry/react");
  if (!Sentry.getClient()) return false;
  Sentry.withScope((scope) => {
    scope.setTag("test", "true");
    Sentry.captureException(new Error("Test report from the UI for test-user@example.com"));
  });
  await Sentry.flush(2000);
  return true;
}

/** Reports an error React caught in a render. A no-op when reporting is off. */
export async function reportRenderError(error: unknown, componentStack?: string) {
  if (!DSN) return;
  const Sentry = await import("@sentry/react");
  if (!Sentry.getClient()) return;
  Sentry.withScope((scope) => {
    scope.setTag("boundary", "app");
    if (componentStack) scope.setContext("react", { componentStack });
    Sentry.captureException(error);
  });
}
