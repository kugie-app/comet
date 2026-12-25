import type { ErrorEvent } from "@sentry/react";
import { describe, expect, it } from "vitest";
import { isReportableHang, scrubEvent, startCrashReports } from "./crash";

describe("crash reports", () => {
  it("never start without a yes, or in a build without a DSN", async () => {
    expect(await startCrashReports(null, "0.1.2")).toBe(false);
    expect(await startCrashReports("off", "0.1.2")).toBe(false);
    // Test builds have no VITE_SENTRY_DSN, like forks and local builds.
    expect(await startCrashReports("on", "0.1.2")).toBe(false);
  });

  it("strip people, requests and links from a report", () => {
    const e = scrubEvent({
      type: undefined,
      message: "send failed for rani@kugie.app",
      user: { email: "me@x.com", ip_address: "1.2.3.4" },
      server_name: "Setas-MacBook-Pro",
      request: { url: "tauri://localhost/?thread=abc" },
      extra: { __serialized__: { message: "Subject: lunch?" } },
      exception: {
        values: [
          {
            type: "TypeError",
            value: "can't open https://x.com/a?token=1",
            stacktrace: { frames: [{ filename: "/Users/seta/x.js", context_line: "const subject = 'Payroll Q4 for everyone';", vars: { body: "hi" } }] },
          },
        ],
      },
      contexts: { culture: { locale: "id-ID", timezone: "Asia/Jakarta" } },
      breadcrumbs: [{ category: "diag", message: "ipc_slow for bima@x.co", data: { arg: "secret" } }],
    } as ErrorEvent);
    const json = JSON.stringify(e);
    for (const leak of ["rani@", "me@x.com", "1.2.3.4", "Setas-MacBook", "thread=abc", "lunch", "token=1", "bima@", "secret", "/Users/seta", "Payroll", "Jakarta", '"hi"'])
      expect(json, leak).not.toContain(leak);
    expect(e.exception?.values?.[0]?.value).toBe("can't open https://x.com/…");
  });
});

describe("isReportableHang", () => {
  it("reports a UI stall only from 3 s, and other hangs always", () => {
    expect(isReportableHang("ui_thread_stall", "ui_thread_stall ms=1001")).toBe(false);
    expect(isReportableHang("ui_thread_stall", "ui_thread_stall ms=3400")).toBe(true);
    expect(isReportableHang("ipc_pending", "ipc_pending cmd=threads_act ms=15000")).toBe(true);
    expect(isReportableHang("ipc_slow", "ipc_slow cmd=x ms=9000")).toBe(false);
  });

  it("leaves out calls that wait on Gmail or on signing in", () => {
    expect(isReportableHang("ipc_pending", "ipc_pending cmd=sync_now ms=15000")).toBe(false);
    expect(isReportableHang("ipc_pending", "ipc_pending cmd=account_connect ms=15000")).toBe(false);
    expect(isReportableHang("ipc_pending", "ipc_pending cmd=threads_list ms=15000")).toBe(true);
  });
});
