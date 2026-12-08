import { Toaster, TooltipProvider } from "@comet/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import App from "../../App";
import { resetFixtures } from "../../fixtures/backend";
import { Shell as RealShell } from "../Shell";
import { readClientJson } from "./ClientForm";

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
    fireEvent.keyDown(window, { key, ...opts });
  });

describe("Onboarding", () => {
  beforeEach(() => resetFixtures({ empty: true }));

  it("walks a first launch from welcome to the inbox", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Mail from people, first." });
    press("Enter");
    await screen.findByRole("heading", { name: "Connect Gmail with your own Google client" });
    expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Client ID"), "48210937-k2v8q9q3e.apps.googleusercontent.com");
    await user.type(screen.getByLabelText(/Client secret/), "GOCSPX-fixture-secret");
    await user.click(screen.getByRole("button", { name: "Connect Gmail" }));

    // Google opens in the browser; the account comes back connected.
    await screen.findByRole("heading", { name: "Add your other accounts" });
    expect(await screen.findByText("Work")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));

    // AI is optional: a key that works shows what the first sort changed.
    await screen.findByRole("heading", { name: "Sort the noise with AI" });
    await user.type(screen.getByLabelText("API key"), "sk-or-v1-fixture-key-3f9a{Enter}");
    expect(await screen.findByText(/Key works/)).toBeInTheDocument();
    expect(await screen.findByText("6 people Gmail filed as Promotions")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open my inbox" }));
    await screen.findByRole("heading", { name: /No one is waiting on you/ });
  });

  it("connects from the JSON file Google downloads", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Mail from people, first." });
    press("Enter");
    await screen.findByRole("heading", { name: "Connect Gmail with your own Google client" });
    const json = JSON.stringify({
      installed: { client_id: "48210937-k2v8q9q3e.apps.googleusercontent.com", client_secret: "GOCSPX-fixture-secret" },
    });
    await user.upload(screen.getByLabelText("Google client JSON file"), new File([json], "client_secret_48210937.json", { type: "application/json" }));
    await screen.findByRole("heading", { name: "Add your other accounts" });
  });

  it("reads Google's client file and refuses anything else", () => {
    expect(readClientJson('{"installed":{"client_id":" a.apps.googleusercontent.com ","client_secret":"GOCSPX-x"}}')).toEqual({
      clientId: "a.apps.googleusercontent.com",
      clientSecret: "GOCSPX-x",
    });
    expect(readClientJson('{"web":{"client_id":"b","client_secret":"c"}}')?.clientId).toBe("b");
    expect(readClientJson('{"installed":{"client_id":"a"}}')).toBeNull();
    expect(readClientJson("not json")).toBeNull();
  });

  it("rejects a client ID that isn't Google's", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Mail from people, first." });
    await user.click(screen.getByRole("button", { name: "Get started" }));
    await user.type(screen.getByLabelText("Client ID"), "not-a-client");
    await user.type(screen.getByLabelText(/Client secret/), "GOCSPX-fixture-secret");
    await user.click(screen.getByRole("button", { name: "Connect Gmail" }));
    expect(await screen.findByText(/ends with \.apps\.googleusercontent\.com/)).toBeInTheDocument();
  });
});

describe("Accounts", () => {
  beforeEach(() => resetFixtures());

  it("adds an account from the chip menu and names it", async () => {
    const user = userEvent.setup();
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    await user.click(screen.getByRole("button", { name: /accounts|Account:/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Add Gmail account/ }));

    await screen.findByText("you@studio.example is connected");
    const name = screen.getByRole("textbox");
    await user.clear(name);
    await user.type(name, "Side project");
    expect(screen.getByText("Work and Personal already use the other two")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Done" }));

    press(",", { metaKey: true });
    await screen.findByRole("heading", { name: "General" });
    await user.click(screen.getByRole("button", { name: /Accounts/ }));
    const list = await screen.findByRole("list", { name: "Accounts" });
    expect(within(list).getByText("Side project")).toBeInTheDocument();
    expect(within(list).getByText("⌃3")).toBeInTheDocument();
  });

  it("disconnects an account after saying what happens, and offers to add it back", async () => {
    const user = userEvent.setup();
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    await user.click(screen.getByRole("button", { name: /accounts|Account:/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Manage accounts/ }));
    await screen.findByRole("heading", { name: "Accounts" });

    await user.click(screen.getByRole("button", { name: "Personal options" }));
    await user.click(await screen.findByRole("menuitem", { name: /Disconnect Personal/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Disconnect Personal?")).toBeInTheDocument();
    expect(await within(dialog).findByText("4,880 messages")).toBeInTheDocument();
    expect(within(dialog).getByText("1 scheduled send is cancelled")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /revoke/ })).toBeChecked();
    // Cancel has focus, so Enter can't disconnect by accident.
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await screen.findByText(/Personal disconnected · \d+ MB cleared/);
    const list = screen.getByRole("list", { name: "Accounts" });
    expect(within(list).queryByText("Personal")).not.toBeInTheDocument();

    // Back in the inbox, Personal's conversations are gone.
    press("Escape");
    await screen.findByText("Ayu Pratiwi");
    expect(screen.queryByText("Daniel Okafor")).not.toBeInTheDocument();
  });

  it("makes another account the default", async () => {
    const user = userEvent.setup();
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press(",", { metaKey: true });
    await user.click(await screen.findByRole("button", { name: /Accounts/ }));
    await user.click(await screen.findByRole("button", { name: "Personal options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));
    await waitFor(() => expect(screen.getByText("Default · ⌃1").closest("li")?.textContent).toContain("Personal"));
  });
});
