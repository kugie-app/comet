import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { call } from "../lib/ipc";
import { CrashReportsQuestion } from "./CrashReports";

describe("CrashReportsQuestion", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("is never asked in a build that can't report", async () => {
    render(<CrashReportsQuestion />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Help fix Comet's bugs?")).toBeNull();
  });

  it("asks once, and saves the answer", async () => {
    window.history.replaceState(null, "", "/?crash=ask");
    const { unmount } = render(<CrashReportsQuestion />);
    await screen.findByText("Help fix Comet's bugs?");
    expect(screen.getByText("Your mail, subjects, names or email addresses")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "No thanks" }));
    await waitFor(() => expect(screen.queryByText("Help fix Comet's bugs?")).toBeNull());
    expect(await call("setting_get", { key: "diagnostics.crash_reports" })).toBe("off");
    unmount();
    render(<CrashReportsQuestion />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Help fix Comet's bugs?")).toBeNull();
  });
});
