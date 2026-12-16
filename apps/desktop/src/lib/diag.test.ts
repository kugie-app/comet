import { afterEach, describe, expect, it, vi } from "vitest";
import { line, SLOW_CALL_MS, STUCK_CALL_MS, timed } from "./diag";

describe("line", () => {
  it("writes an event and plain fields", () => {
    expect(line("ipc_slow", { cmd: "threads_act", ms: 3200, skipped: undefined })).toBe("ipc_slow cmd=threads_act ms=3200");
    expect(line("js_error", { message: "x is undefined" })).toBe('js_error message="x is undefined"');
  });
});

describe("timed", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("logs a slow call once it finishes, and stays quiet for a fast one", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let t = 0;
    await timed("threads_list", async () => "ok", () => t);
    expect(warn).not.toHaveBeenCalled();
    await timed("threads_act", async () => (t += SLOW_CALL_MS + 200), () => t);
    expect(warn).toHaveBeenCalledWith(`comet: ipc_slow cmd=threads_act ms=${SLOW_CALL_MS + 200}`);
  });

  it("logs a call that hangs while it is still pending", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let finish!: () => void;
    const p = timed("threads_act", () => new Promise<void>((r) => (finish = r)));
    vi.advanceTimersByTime(STUCK_CALL_MS);
    expect(warn).toHaveBeenCalledWith(`comet: ipc_pending cmd=threads_act ms=${STUCK_CALL_MS}`);
    finish();
    await p;
  });

  it("logs the error kind and passes the error on", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(timed("thread_get", () => Promise.reject({ kind: "store", message: "secret subject" }), () => 0)).rejects.toMatchObject({
      kind: "store",
    });
    expect(log).toHaveBeenCalledWith("comet: ipc_error cmd=thread_get kind=store ms=0");
  });
});
