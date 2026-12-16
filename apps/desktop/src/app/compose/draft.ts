import { messageTime } from "../../lib/time";
import type { Addr, ComposeMode, Draft, Message, ThreadDetail } from "../../lib/types";

export function emptyDraft(account: string): Draft {
  return {
    account,
    to: [],
    cc: [],
    bcc: [],
    subject: "",
    html: "",
    text: "",
    quoteHtml: null,
    quoteText: null,
    threadId: null,
    inReplyTo: null,
    references: null,
    draftId: null,
    attachments: [],
    mode: "new",
  };
}

const lower = (s: string) => s.toLowerCase();
const isMine = (m: Message) => lower(m.from.email) === lower(m.accountId) || m.labels.includes("SENT");

function prefixed(subject: string, prefix: "Re" | "Fwd"): string {
  const s = subject.trim();
  return new RegExp(`^${prefix}:`, "i").test(s) ? s : `${prefix}: ${s}`;
}

function escape(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function addrText(a: Addr) {
  return a.name ? `${a.name} <${a.email}>` : a.email;
}

function uniq(list: Addr[], not: string[]): Addr[] {
  const seen = new Set(not.map(lower));
  const out: Addr[] = [];
  for (const a of list) {
    if (seen.has(lower(a.email))) continue;
    seen.add(lower(a.email));
    out.push(a);
  }
  return out;
}

function parseReplyTo(raw: string | null): Addr | null {
  if (!raw) return null;
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1]!.trim(), email: m[2]!.trim() };
  return raw.includes("@") ? { name: "", email: raw.trim() } : null;
}

/** A reply, reply-all or forward of a thread's last message, sent from the thread's account. */
export function replyDraft(detail: ThreadDetail, mode: Exclude<ComposeMode, "new">): Draft {
  const msgs = detail.messages;
  // Reply to the last message someone else sent; if only you wrote, continue your own.
  const last = msgs[msgs.length - 1]!;
  const target = [...msgs].reverse().find((m) => !isMine(m)) ?? last;
  const account = detail.thread.accountId;
  const d = emptyDraft(account);
  d.mode = mode;
  const quoteHead =
    mode === "forward"
      ? `---------- Forwarded message ----------\nFrom: ${addrText(target.from)}\nDate: ${messageTime(target.internalDate)}\nSubject: ${target.subject}\nTo: ${target.to.map(addrText).join(", ")}`
      : `On ${messageTime(target.internalDate)}, ${addrText(target.from)} wrote:`;
  const body = target.bodyText ?? target.snippet;
  d.quoteText = `${quoteHead}\n\n${mode === "forward" ? body : body.split("\n").map((l) => `> ${l}`).join("\n")}`;
  const original = target.bodyHtml ?? `<div style="white-space:pre-wrap">${escape(body)}</div>`;
  d.quoteHtml =
    mode === "forward"
      ? `<div class="gmail_quote">${escape(quoteHead).replace(/\n/g, "<br>")}<br><br>${original}</div>`
      : `<div class="gmail_quote">${escape(quoteHead)}<blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${original}</blockquote></div>`;

  if (mode === "forward") {
    d.subject = prefixed(target.subject, "Fwd");
    return d;
  }
  d.subject = prefixed(target.subject, "Re");
  d.threadId = detail.thread.id;
  d.inReplyTo = target.messageIdHeader;
  d.references = [target.referencesHeader, target.messageIdHeader].filter(Boolean).join(" ") || null;
  if (isMine(target)) {
    d.to = target.to;
    if (mode === "replyAll") d.cc = uniq(target.cc, [account]);
  } else {
    const replyTo = parseReplyTo(target.replyTo) ?? target.from;
    d.to = [replyTo];
    if (mode === "replyAll") d.cc = uniq([...target.to, ...target.cc], [account, replyTo.email]);
  }
  return d;
}

/** Nothing worth keeping as a draft. */
export function isBlank(d: Draft): boolean {
  return !d.text.trim() && !d.subject.trim() && d.attachments.length === 0 && (d.mode !== "new" || d.to.length === 0);
}

/** "Ayu Pratiwi, Bima Santoso" */
export function names(list: Addr[]): string {
  return list.map((a) => a.name || a.email).join(", ");
}

/** "Rani Kusuma <rani@x>", "rani@x" or a bare name typed by the user → an address, if valid. */
export function parseAddress(input: string): Addr | null {
  const s = input.trim().replace(/[,;]$/, "");
  const angle = s.match(/^(.*)<([^>]+)>$/);
  const email = (angle ? angle[2]! : s).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { name: angle ? angle[1]!.trim().replace(/^"|"$/g, "") : "", email };
}

/** A new message from a `mailto:` link (RFC 6068): recipients, then optional cc, bcc, subject and body. */
export function mailtoDraft(url: string, account: string): Draft {
  const d = emptyDraft(account);
  const rest = url.trim().replace(/^mailto:/i, "");
  const q = rest.indexOf("?");
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, "%20"));
    } catch {
      return s;
    }
  };
  const addrs = (s: string) =>
    decode(s)
      .split(",")
      .map(parseAddress)
      .filter((a): a is Addr => a !== null);
  d.to = addrs(q < 0 ? rest : rest.slice(0, q));
  if (q >= 0) {
    for (const pair of rest.slice(q + 1).split("&")) {
      const eq = pair.indexOf("=");
      const key = (eq < 0 ? pair : pair.slice(0, eq)).toLowerCase();
      const value = eq < 0 ? "" : pair.slice(eq + 1);
      if (key === "to") d.to = uniq([...d.to, ...addrs(value)], []);
      else if (key === "cc") d.cc = addrs(value);
      else if (key === "bcc") d.bcc = addrs(value);
      else if (key === "subject") d.subject = decode(value);
      else if (key === "body") {
        d.text = decode(value);
        d.html = d.text
          .split(/\r?\n/)
          .map((line) => `<p>${escape(line)}</p>`)
          .join("");
      }
    }
  }
  return d;
}
