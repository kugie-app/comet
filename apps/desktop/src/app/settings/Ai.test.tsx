import { Toaster, TooltipProvider } from "@comet/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { call } from "../../lib/ipc";
import { resetFixtures } from "../../fixtures/backend";
import { Shell as RealShell } from "../Shell";
import { compact } from "./AiUsage";
import { modelLabel } from "./Ai";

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

async function openSettings(section: RegExp) {
  const user = userEvent.setup();
  render(<Shell />);
  await screen.findByText("Daniel Okafor");
  press(",", { metaKey: true });
  await screen.findByRole("heading", { name: "General" });
  await user.click(within(screen.getByRole("navigation", { name: "Settings" })).getByRole("button", { name: section }));
  return user;
}

beforeEach(() => resetFixtures());

describe("Settings › AI", () => {
  it("turns AI off and back on without losing the key", async () => {
    const user = await openSettings(/^AI$/);
    await screen.findByRole("heading", { name: "AI" });
    expect(screen.getByText("sk-or-v1••••3f9a")).toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: "Use AI" }));
    expect(await screen.findByText(/Off\. Comet sorts with Gmail's categories/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove key" })).toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: "Use AI" }));
    expect(await screen.findByText(/Sorting, Write with AI and summaries/)).toBeInTheDocument();
  });

  it("refuses a key the provider rejects and keeps the old one", async () => {
    const user = await openSettings(/^AI$/);
    await user.click(await screen.findByRole("button", { name: "Replace" }));
    await user.type(screen.getByLabelText("API key"), "sk-bad{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/refused the key/);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("sk-or-v1••••3f9a")).toBeInTheDocument();
  });

  it("asks for a base URL with a custom provider", async () => {
    const user = await openSettings(/^AI$/);
    await user.click(await screen.findByRole("radio", { name: "Custom" }));
    expect(await screen.findByLabelText("Base URL")).toBeInTheDocument();
    expect(screen.getByText(/to [^\s]+, straight from this Mac|to your provider, straight from this Mac/)).toBeInTheDocument();
  });
});

describe("Settings › AI usage", () => {
  it("shows what AI sorted, what it cost and where tokens went", async () => {
    const user = await openSettings(/AI usage/);
    await screen.findByRole("heading", { name: "AI usage" });
    expect(screen.getByText(/sent with your key/)).toBeInTheDocument();
    expect(screen.getByText("Emails sorted")).toBeInTheDocument();
    expect(screen.getByText("vs the 30 days before")).toBeInTheDocument();
    expect(screen.getByText(/per 1M tokens/)).toBeInTheDocument();
    const byFeature = screen.getByRole("list", { name: "By feature" });
    expect(within(byFeature).getByText("Write with AI")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "By account" })).getByText("Work")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "7 days" }));
    expect(await screen.findByText("vs the 7 days before")).toBeInTheDocument();
  });

  it("explains itself while AI is off", async () => {
    await call("ai_remove_key");
    const user = await openSettings(/AI usage/);
    expect(await screen.findByRole("heading", { name: "AI is off" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Turn on AI" }));
    expect(await screen.findByRole("heading", { name: "AI" })).toBeInTheDocument();
  });
});

describe("Write with AI and summaries", () => {
  it("writes a new message with ⌘J and can take it back", async () => {
    const user = userEvent.setup();
    render(<Shell />);
    await screen.findByText("Daniel Okafor");
    press("c");
    await screen.findByText("New message");
    fireEvent.keyDown(screen.getByLabelText("Subject"), { key: "j", metaKey: true });
    const prompt = await screen.findByLabelText("Tell AI what to write");
    await user.type(prompt, "say yes to Thursday{Enter}");
    await waitFor(() => expect(screen.getByLabelText("Message")).toHaveTextContent(/Thursday works for me/));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByLabelText("Message")).not.toHaveTextContent(/Thursday works for me/));
  });

  it("summarises a long thread above its messages", async () => {
    render(<Shell />);
    fireEvent.click(await screen.findByText("Offsite dates"));
    const summary = await screen.findByRole("region", { name: "Summary" });
    expect(summary).toHaveTextContent(/settled on the 14th/);
  });

  it("formats tokens and model names the way Paper does", () => {
    expect(compact(784_000, 0)).toBe("784k");
    expect(compact(41_200)).toBe("41.2k");
    expect(compact(1_230_000)).toBe("1.23M");
    expect(modelLabel("typesafe/jev-1.13")).toBe("Jev 1.13");
    expect(modelLabel("anthropic/claude-haiku-5.5")).toBe("Claude Haiku 5.5");
  });
});
