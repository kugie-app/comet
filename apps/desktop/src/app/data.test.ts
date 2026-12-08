import { describe, expect, it } from "vitest";
import type { Thread } from "../lib/types";
import { groupInbox, senderSummary, threadSender } from "./data";

const t = (over: Partial<Thread>): Thread => ({
  accountId: "you@kugie.app",
  id: Math.random().toString(),
  subject: "s",
  snippet: "",
  lastDate: 0,
  messageCount: 1,
  participants: ["Ayu Pratiwi"],
  lastFromEmail: "a@x",
  lastFromName: "Ayu",
  unread: false,
  starred: false,
  inInbox: true,
  category: null,
  kind: "person",
  kindSource: "rules",
  unsubscribeId: null,
  ...over,
});

describe("groupInbox", () => {
  it("keeps people first and orders stacks", () => {
    const g = groupInbox([
      t({ kind: "receipts", lastFromName: "Grab" }),
      t({}),
      t({ kind: "newsletters", lastFromName: "Weekly Brief", unread: true }),
      t({ kind: "newsletters", lastFromName: "Weekly Brief" }),
    ]);
    expect(g.people).toHaveLength(1);
    expect(g.stacks.map((s) => s.kind)).toEqual(["newsletters", "receipts"]);
    expect(g.stacks[0]!.senders).toEqual(["Weekly Brief"]);
    expect(g.stacks[0]!.unread).toBe(1);
  });
});

describe("labels", () => {
  it("summarises senders", () => {
    expect(senderSummary(["A", "B"])).toBe("A, B");
    expect(senderSummary(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C, D and 2 more");
  });
  it("names group threads by first names", () => {
    expect(threadSender(t({ participants: ["Mira Hart", "You", "Theo Wibowo"] }))).toBe("Mira, Theo");
    expect(threadSender(t({ participants: ["You"] }))).toBe("You");
  });
});
