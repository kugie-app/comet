/**
 * Local diagnostics from the UI. Lines go to Comet's log file on this Mac (through the log
 * plugin, which scrubs addresses and URLs on the Rust side) or to the console in the browser
 * build. Log an event name and plain fields: commands, durations, counts, kinds. Never a
 * subject, a body, a name or an address.
 */

// Not imported from ./ipc, which imports this module.
const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type Fields = Record<string, string | number | boolean | null | undefined>;
export type Level = "debug" | "info" | "warn" | "error";

/**
 * "ipc_slow cmd=threads_act ms=3200". Values are not quoted: the scrubber masks quoted text,
 * which would hide a plain message like "x is undefined". Newlines are flattened.
 */
export function line(event: string, fields: Fields = {}): string {
  const parts = Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${String(v).replace(/\s+/g, " ")}`);
  return [event, ...parts].join(" ");
}

let plugin: Promise<typeof import("@tauri-apps/plugin-log")> | null = null;

export type Sink = (level: Level, event: string, text: string) => void;
let sink: Sink | null = null;

/** Another place each line goes as well: crash reports, when the user turned them on. */
export function setDiagSink(fn: Sink | null) {
  sink = fn;
}

function write(level: Level, event: string, fields?: Fields) {
  const text = line(event, fields);
  sink?.(level, event, text);
  if (!inTauri) {
    if (level !== "debug") console[level === "info" ? "log" : level](`comet: ${text}`);
    return;
  }
  plugin ??= import("@tauri-apps/plugin-log");
  void plugin.then((p) => p[level](text)).catch(() => {});
}

export const diag = {
  debug: (event: string, fields?: Fields) => write("debug", event, fields),
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  error: (event: string, fields?: Fields) => write("error", event, fields),
};

/** IPC calls slower than this are logged once they finish. */
export const SLOW_CALL_MS = 3_000;
/** A call still pending after this is logged while it hangs, in case it never returns. */
export const STUCK_CALL_MS = 15_000;

/** Wraps an IPC call: logs it when it is slow, when it hangs, and when it fails unexpectedly. */
export async function timed<T>(cmd: string, run: () => Promise<T>, now: () => number = () => performance.now()): Promise<T> {
  const started = now();
  const stuck = setTimeout(() => diag.warn("ipc_pending", { cmd, ms: STUCK_CALL_MS }), STUCK_CALL_MS);
  try {
    const result = await run();
    const ms = Math.round(now() - started);
    if (ms > SLOW_CALL_MS) diag.warn("ipc_slow", { cmd, ms });
    return result;
  } catch (e) {
    const kind = (e as { kind?: string } | null)?.kind ?? "exception";
    diag.info("ipc_error", { cmd, kind, ms: Math.round(now() - started) });
    throw e;
  } finally {
    clearTimeout(stuck);
  }
}

let installed = false;

/**
 * Starts the UI's watchdogs, once:
 * - uncaught errors and rejected promises go to the log;
 * - a 2-second heartbeat notices a stalled UI thread (the timer fires late) and a slow round
 *   trip to Rust (the ping answers late). Hidden windows are skipped: macOS throttles them.
 */
export function startDiagnostics(ping: () => Promise<unknown>) {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => diag.error("js_error", { message: e.message, at: `${e.filename}:${e.lineno}` }));
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as { message?: string; kind?: string } | undefined;
    diag.error("js_unhandled_rejection", { message: r?.message ?? r?.kind ?? String(e.reason) });
  });

  const every = 2_000;
  let expected = performance.now() + every;
  setInterval(() => {
    const t = performance.now();
    const late = Math.round(t - expected);
    expected = t + every;
    if (document.visibilityState !== "visible") return;
    if (late > 1_000) diag.warn("ui_thread_stall", { ms: late });
    void ping().then(() => {
      const ms = Math.round(performance.now() - t);
      if (ms > 1_000) diag.warn("ipc_heartbeat_slow", { ms });
    });
  }, every);
}
