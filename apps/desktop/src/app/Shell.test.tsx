import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Shell } from "./Shell";

const press = (key: string, opts: Partial<KeyboardEventInit> = {}) =>
  act(() => {
    fireEvent.keyDown(window, { key, code: /^\d$/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`, ...opts });
  });

describe("Inbox", () => {
  it("lists people first, then stacks, and moves with j/k", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    expect(screen.getByRole("heading").textContent).toContain("4 people are waiting on you");
    expect(screen.getByText("Newsletters")).toBeInTheDocument();
    const selected = () => screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");
    expect(selected()?.textContent).toContain("Daniel Okafor");
    press("j");
    expect(selected()?.textContent).toContain("Ayu Pratiwi");
    // The chip follows the selected row's account.
    expect(screen.getByRole("button", { name: "Account: Work" })).toBeInTheDocument();
  });

  it("archives with e and undoes with z", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("e");
    await waitFor(() => expect(screen.queryByText("Daniel Okafor")).not.toBeInTheDocument());
    press("z");
    await screen.findByText("Daniel Okafor");
  });

  it("pins an account with ⌃2 and unpins with ⌃0", async () => {
    render(<Shell />);
    await screen.findByText("Ayu Pratiwi");
    press("2", { ctrlKey: true });
    await waitFor(() => expect(screen.queryByText("Ayu Pratiwi")).not.toBeInTheDocument());
    expect(screen.getByText("Personal only")).toBeInTheDocument();
    press("0", { ctrlKey: true });
    await screen.findByText("Ayu Pratiwi");
  });
});
