import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Toaster, TooltipProvider } from "@comet/ui";
import { beforeEach, describe, expect, it } from "vitest";
import { resetFixtures } from "../fixtures/backend";
import { Shell as RealShell } from "./Shell";

beforeEach(() => resetFixtures());

/** The shell as App renders it, with toasts. */
function Shell() {
  return (
    <TooltipProvider>
      <RealShell />
      <Toaster />
    </TooltipProvider>
  );
}

const press = (key: string, opts: Partial<KeyboardEventInit> = {}) =>
  act(() => {
    fireEvent.keyDown(window, { key, code: /^\d$/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`, ...opts });
  });

describe("Inbox", () => {
  it("lists people first, then stacks, and moves with j/k", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    expect(screen.getByText("Waiting on you").parentElement?.textContent).toBe("Waiting on you4");
    expect(screen.getByText("Newsletters")).toBeInTheDocument();
    const selected = () => screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");
    expect(selected()?.textContent).toContain("Daniel Okafor");
    press("j");
    expect(selected()?.textContent).toContain("Ayu Pratiwi");
    // The avatar follows the selected row's account.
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

  it("selects several with ⇧J and archives them all with e", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("J", { shiftKey: true });
    press("ArrowDown", { code: "ArrowDown", shiftKey: true });
    const marked = () => screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true");
    expect(marked()).toHaveLength(3);
    press("e");
    await screen.findByText("Archived 3 conversations");
    await waitFor(() => expect(screen.queryByText("Ayu Pratiwi")).not.toBeInTheDocument());
    expect(screen.queryByText("Daniel Okafor")).not.toBeInTheDocument();
    expect(screen.getByText("Rani Kusuma")).toBeInTheDocument();
    expect(marked()).toHaveLength(1);
  });

  it("offers bulk actions in ⌘K and drops the selection with Esc", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("J", { shiftKey: true });
    press("k", { metaKey: true });
    fireEvent.click(await screen.findByText("Star 2 conversations"));
    await screen.findByText("Starred 2 conversations");
    press("J", { shiftKey: true });
    press("Escape", { code: "Escape" });
    const marked = screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true");
    expect(marked).toHaveLength(1);
  });

  it("pins an account with ⌃2 and unpins with ⌃0", async () => {
    render(<Shell />);
    await screen.findByText("Ayu Pratiwi");
    press("2", { ctrlKey: true });
    await waitFor(() => expect(screen.queryByText("Ayu Pratiwi")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Account: Personal" })).toBeInTheDocument();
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

  it("archives a Shift-selected range inside a stack; Esc drops the range before leaving", async () => {
    await openNotifications();
    press("ArrowDown", { code: "ArrowDown", shiftKey: true });
    press("Escape", { code: "Escape" });
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    press("J", { shiftKey: true });
    press("e");
    await screen.findByText("Archived 2 conversations");
  });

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

  it("puts the keyboard in the conversation it opens, so it scrolls at once", async () => {
    await openAyu();
    await waitFor(() => expect(document.activeElement?.hasAttribute("data-thread-scroller")).toBe(true));
  });

  it("goes back with ⌘[", async () => {
    await openAyu();
    press("[", { metaKey: true, code: "BracketLeft" });
    await screen.findByText("Daniel Okafor");
  });

  it("archives with e and moves on to the next conversation", async () => {
    await openAyu();
    press("e");
    await screen.findByText("2 of 3");
    expect(screen.queryByRole("heading", { name: "Contract draft for January" })).not.toBeInTheDocument();
  });

  it("archiving everything in a row never comes back to an archived conversation", async () => {
    await openAyu();
    const seen = new Set<string>();
    // Archive until the list runs out; each step must land on a conversation not seen before.
    for (let n = 0; n < 10; n++) {
      const title = screen.queryByRole("heading", { level: 1 })?.textContent ?? "";
      const onList = () => !!screen.queryByText("Waiting on you");
      if (!screen.queryByText(/^\d+ of \d+$/)) break;
      expect(seen.has(title)).toBe(false);
      seen.add(title);
      press("e");
      // The next conversation (or the list, at the end) has a title of its own.
      await waitFor(() => {
        const now = screen.queryByRole("heading", { level: 1 })?.textContent;
        expect((now && now !== title) || onList()).toBeTruthy();
      });
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("Composer", () => {
  it("writes to a suggested person, sends with ⌘↵ and takes it back with z", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("c");
    await screen.findByText("New message");
    const to = screen.getByLabelText("To");
    fireEvent.change(to, { target: { value: "rani" } });
    const option = await screen.findByRole("option", { name: /Rani Kusuma/ });
    fireEvent.mouseDown(option);
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Comet beta" } });
    act(() => {
      fireEvent.keyDown(screen.getByLabelText("Subject"), { key: "Enter", code: "Enter", metaKey: true });
    });
    await waitFor(() => expect(screen.queryByText("New message")).not.toBeInTheDocument());
    await screen.findByText("Sending…");
    press("z");
    await screen.findByText("New message");
    expect(screen.getByLabelText("Subject")).toHaveValue("Comet beta");
    expect(within(screen.getByRole("dialog")).getByText("Rani Kusuma")).toBeInTheDocument();
  });

  it("explains that Send later runs on this Mac before the first schedule", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("c");
    const to = await screen.findByLabelText("To");
    fireEvent.change(to, { target: { value: "rani@kusuma.example" } });
    fireEvent.keyDown(to, { key: "Enter", code: "Enter" });
    act(() => {
      fireEvent.keyDown(to, { key: "L", code: "KeyL", metaKey: true, shiftKey: true });
    });
    await screen.findByText("Send later runs on this Mac");
    expect(screen.getByText(/Schedule send in Gmail/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Schedule here"));
    const first = await screen.findByRole("option", { name: /Later today/ });
    fireEvent.click(first);
    await screen.findByText(/Scheduled for today, 18:00/);
  });

  it("replies inline from a thread and collapses with Esc", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("j");
    press("Enter", { code: "Enter" });
    await screen.findByRole("heading", { name: "Contract draft for January" });
    press("r");
    await screen.findByText("Quoted text hidden · Esc to collapse");
    expect(screen.getByText(/Reply to/).textContent).toContain("Ayu Pratiwi");
    act(() => {
      fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Escape", code: "Escape" });
    });
    await waitFor(() => expect(screen.queryByText("Quoted text hidden · Esc to collapse")).not.toBeInTheDocument());
  });
});

describe("Command menu and shortcuts", () => {
  it("runs an action on the selected conversation from ⌘K", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("k", { metaKey: true });
    await screen.findByText("Command menu");
    expect(screen.getAllByText("Lunch Thursday?").length).toBeGreaterThan(1);
    const input = screen.getByPlaceholderText("Search mail or run a command");
    fireEvent.change(input, { target: { value: "archive conv" } });
    act(() => {
      fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
    });
    await waitFor(() => expect(screen.queryByText("Daniel Okafor")).not.toBeInTheDocument());
  });

  it("searches from / in the title bar and opens results", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("/", { code: "Slash" });
    // The nav icons turn into the search field, focused.
    const input = await screen.findByRole("textbox", { name: "Search mail" });
    expect(screen.queryByRole("button", { name: "Inbox" })).not.toBeInTheDocument();
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.change(input, { target: { value: "contract" } });
    await screen.findByText("Results");
    await waitFor(() => expect(screen.queryByText("Daniel Okafor")).not.toBeInTheDocument());
    // Enter hands the keyboard to the results; Enter again opens the first.
    fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
    press("Enter", { code: "Enter" });
    await screen.findByRole("heading", { name: "Contract draft for January" });
    // Back on the results, Esc closes the search and returns to the inbox.
    press("Escape", { code: "Escape" });
    const again = await screen.findByRole("textbox", { name: "Search mail" });
    expect(again).toHaveValue("contract");
    fireEvent.keyDown(again, { key: "Escape", code: "Escape" });
    await screen.findByText("Daniel Okafor");
    expect(screen.getByRole("button", { name: "Inbox" })).toBeInTheDocument();
  });

  it("opens the cheat sheet with ? and goes to Starred with G S", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("?", { code: "Slash", shiftKey: true });
    await screen.findByText("Keyboard shortcuts");
    // Radix closes dialogs from a document listener.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByText("Keyboard shortcuts")).not.toBeInTheDocument());
    press("g");
    press("s");
    await screen.findByText("Starred");
    expect(screen.getByRole("button", { name: "Starred" })).toHaveAttribute("aria-pressed", "true");
  });

  it("reminds me later: explains it runs on this Mac, then archives until then", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("h");
    await screen.findByText("Remind me runs on this Mac");
    expect(screen.getByText(/Snooze in the Gmail app/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Remind me here"));
    fireEvent.click(await screen.findByRole("option", { name: /Tomorrow morning/ }));
    await screen.findByText("Back tomorrow, 08:00");
    await waitFor(() => expect(screen.queryByText("Daniel Okafor")).not.toBeInTheDocument());
    press("z");
    await screen.findByText("Daniel Okafor");
  });
});

describe("Updates", () => {
  it("offers a restart once a new version has installed", async () => {
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    const { fixtureEvents } = await import("../fixtures/backend");
    act(() => {
      fixtureEvents.dispatchEvent(new CustomEvent("update-ready", { detail: { version: "0.2.0" } }));
    });
    expect(await screen.findByText("Comet 0.2.0 is ready")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restart" })).toBeInTheDocument();
  });
});
