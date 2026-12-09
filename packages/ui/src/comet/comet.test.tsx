import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccountChip } from "./account-chip";
import { colorFor, initialsOf } from "./avatar";
import { ConversationRow, StackRow } from "./rows";

const work = { id: "w", name: "Work", domain: "kugie.app", color: "#5f7896" };
const personal = { id: "p", name: "Personal", domain: "gmail.com", color: "#9a7b62" };

describe("initialsOf", () => {
  it("takes first and last initials", () => {
    expect(initialsOf("Ayu Pratiwi")).toBe("AP");
    expect(initialsOf("GitHub")).toBe("G");
    expect(initialsOf("  ")).toBe("?");
    expect(initialsOf("Daniel van der Berg")).toBe("DB");
  });
  it("gives a sender the same colour every time", () => {
    expect(colorFor("ayu@example.com")).toBe(colorFor("ayu@example.com"));
  });
});

describe("AccountChip", () => {
  it("shows the account count when nothing is selected", () => {
    render(<AccountChip accounts={[work, personal]} current={null} />);
    expect(screen.getByRole("button", { name: "2 accounts" })).toBeInTheDocument();
  });

  it("follows the current account and animates the change", () => {
    vi.useFakeTimers();
    const { rerender } = render(<AccountChip accounts={[work, personal]} current={work} />);
    expect(screen.getByText("kugie.app")).toBeInTheDocument();
    rerender(<AccountChip accounts={[work, personal]} current={personal} />);
    // Both labels are on screen while the roll plays.
    expect(screen.getByText("kugie.app")).toBeInTheDocument();
    expect(screen.getByText("gmail.com")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(250));
    expect(screen.queryByText("kugie.app")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("says 'only' and shows ⌃0 when pinned", () => {
    render(<AccountChip accounts={[work, personal]} current={work} pinned={personal} />);
    expect(screen.getByText("Personal only")).toBeInTheDocument();
    expect(screen.getByText("⌃0")).toBeInTheDocument();
  });
});

describe("rows", () => {
  it("offers Archive on the selected conversation and puts the day in the gutter", () => {
    render(<ConversationRow sender="Ayu" subject="Hi" snippet="there" day="Today" selected />);
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByText("Archive")).toBeInTheDocument();
    expect(screen.getByText("E")).toBeInTheDocument();
  });

  it("offers Archive all on a selected stack", () => {
    render(<StackRow kind="notifications" senders="GitHub" count={4} selected />);
    expect(screen.getByText("Archive all")).toBeInTheDocument();
    expect(screen.getByText("⇧E")).toBeInTheDocument();
  });
});
