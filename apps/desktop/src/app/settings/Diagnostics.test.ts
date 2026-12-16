import { describe, expect, it } from "vitest";
import { bugReportUrl } from "./Diagnostics";

describe("bugReportUrl", () => {
  it("fills the version fields of the bug form, and nothing from the log", () => {
    const url = new URL(bugReportUrl("Comet 0.1.2\nmacOS 15.2 (aarch64)\nAccounts: 2\n\n--- Last log lines ---\nwarn ipc_slow"));
    expect(url.origin + url.pathname).toBe("https://github.com/kugie-app/comet/issues/new");
    expect(url.searchParams.get("template")).toBe("bug_report.yml");
    expect(url.searchParams.get("comet-version")).toBe("0.1.2");
    expect(url.searchParams.get("macos-version")).toBe("15.2 (aarch64)");
    expect(url.search).not.toContain("ipc_slow");
  });
});
