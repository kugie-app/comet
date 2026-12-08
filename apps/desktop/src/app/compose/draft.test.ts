import { describe, expect, it } from "vitest";
import type { Message, ThreadDetail } from "../../lib/types";
import { isBlank, emptyDraft, parseAddress, replyDraft } from "./draft";

const ME = "you@kugie.app";
const m = (over: Partial<Message>): Message =>
  ({
    accountId: ME,
    id: "m",
    threadId: "t",
    internalDate: 0,
    from: { name: "Ayu Pratiwi", email: "ayu@lumen.example" },
    to: [{ name: "You", email: ME }],
    cc: [{ name: "Bima Santoso", email: "bima@lumen.example" }],
    replyTo: null,
    subject: "Contract draft",
    snippet: "",
    bodyText: "Updated draft attached.",
    bodyHtml: null,
    labels: ["INBOX"],
    listUnsubscribe: null,
    messageIdHeader: "<a1@lumen>",
    referencesHeader: "<a0@lumen>",
    attachments: [],
    ...over,
  }) as Message;

const detail = (messages: Message[]): ThreadDetail => ({ thread: { accountId: ME, id: "t" } as ThreadDetail["thread"], messages });

describe("replyDraft", () => {
  it("replies to the sender in the same thread", () => {
    const d = replyDraft(detail([m({})]), "reply");
    expect(d.to.map((a) => a.email)).toEqual(["ayu@lumen.example"]);
    expect(d.cc).toEqual([]);
    expect(d.subject).toBe("Re: Contract draft");
    expect(d.threadId).toBe("t");
    expect(d.inReplyTo).toBe("<a1@lumen>");
    expect(d.references).toBe("<a0@lumen> <a1@lumen>");
    expect(d.quoteText).toContain("> Updated draft attached.");
    expect(d.account).toBe(ME);
  });

  it("reply all copies everyone except you", () => {
    const d = replyDraft(detail([m({})]), "replyAll");
    expect(d.cc.map((a) => a.email)).toEqual(["bima@lumen.example"]);
  });

  it("honours Reply-To and does not double Re:", () => {
    const d = replyDraft(detail([m({ replyTo: "Lumen Legal <desk@lumen.example>", subject: "RE: Contract" })]), "reply");
    expect(d.to).toEqual([{ name: "Lumen Legal", email: "desk@lumen.example" }]);
    expect(d.subject).toBe("RE: Contract");
  });

  it("forwards without recipients or thread", () => {
    const d = replyDraft(detail([m({})]), "forward");
    expect(d.to).toEqual([]);
    expect(d.threadId).toBeNull();
    expect(d.subject).toBe("Fwd: Contract draft");
    expect(d.quoteText).toContain("Forwarded message");
  });
});

describe("addresses", () => {
  it("parses typed addresses", () => {
    expect(parseAddress("rani@kusuma.example")).toEqual({ name: "", email: "rani@kusuma.example" });
    expect(parseAddress("Rani Kusuma <rani@kusuma.example>,")).toEqual({ name: "Rani Kusuma", email: "rani@kusuma.example" });
    expect(parseAddress("rani")).toBeNull();
  });

  it("knows a blank draft", () => {
    expect(isBlank(emptyDraft(ME))).toBe(true);
    expect(isBlank({ ...emptyDraft(ME), text: "Hi" })).toBe(false);
  });
});
