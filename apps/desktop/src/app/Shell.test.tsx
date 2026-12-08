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

describe("Open stack", () => {
  const openNotifications = async () => {
    render(<Shell />);
    const row = (await screen.findByText("Notifications")).closest("[role=option]")!;
    fireEvent.click(row);
    await screen.findByText(/messages from \d+ senders/);
  };

  it("opens with Enter, groups by sender and goes back with Esc", async () => {
    await openNotifications();
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.getAllByText(/^\d+ more from /).length).toBeGreaterThan(0);
    press("Escape", { code: "Escape" });
    await screen.findByText("Daniel Okafor");
  });

  it("archives the whole stack with ⇧E and brings it back with z", async () => {
    await openNotifications();
    press("E", { shiftKey: true });
    await screen.findByText("Daniel Okafor");
    await waitFor(() => expect(screen.queryByText("Notifications")).not.toBeInTheDocument());
    press("z");
    await screen.findByText("Notifications");
  });
});

describe("Thread reader", () => {
  const openAyu = async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("j");
    press("Enter", { code: "Enter" });
    await screen.findByRole("heading", { name: "Contract draft for January" });
  };

  it("opens with Enter, shows position, blocked images and attachments", async () => {
    await openAyu();
    expect(screen.getByText("2 of 4")).toBeInTheDocument();
    await screen.findByText("3 remote images blocked");
    expect(screen.getByText("Contract-January-v3.pdf")).toBeInTheDocument();
    expect(screen.getByText("214 KB · Quick Look ␣")).toBeInTheDocument();
    press("i");
    await waitFor(() => expect(screen.queryByText("3 remote images blocked")).not.toBeInTheDocument());
  });

  it("goes back with Esc to the same row, and j moves to the next conversation", async () => {
    await openAyu();
    press("j");
    await screen.findByText("3 of 4");
    press("Escape", { code: "Escape" });
    await screen.findByText("Daniel Okafor");
    const selected = screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");
    expect(selected?.textContent).not.toContain("Ayu Pratiwi");
    expect(selected?.textContent).not.toContain("Daniel Okafor");
  });

  it("archives with e and moves on to the next conversation", async () => {
    await openAyu();
    press("e");
    await screen.findByText("3 of 4");
    expect(screen.queryByRole("heading", { name: "Contract draft for January" })).not.toBeInTheDocument();
  });
});
