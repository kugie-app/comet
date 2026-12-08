// Browser fixture mode: answers IPC calls from memory so every screen can be developed and
// screenshotted without Tauri, Google or the Keychain. Never used inside the app.
import type { Args, CommandName, Result } from "../lib/ipc";
import type { Account, Action, ClientStatus, Draft, Thread } from "../lib/types";
import { buildFixtureMail, FIXTURE_NOW } from "./mail";

export const fixtureEvents = new EventTarget();

const params = new URLSearchParams(window.location.search);
/** ?fixture=empty starts with no client and no accounts (first launch). */
const empty = params.get("fixture") === "empty";

function fresh() {
  const mail = empty ? { threads: [], messages: [] } : buildFixtureMail(FIXTURE_NOW);
  return {
    threads: mail.threads as Thread[],
    messages: mail.messages,
    client: (empty ? null : "4821…9q3e.apps.googleusercontent.com") as string | null,
    accounts: (empty
      ? []
      : [
          account("you@kugie.app", "Work", 1, 0),
          account("you@gmail.com", "Personal", 2, 1),
        ]) as Account[],
  };
}

const db = fresh();

/** Tests: start every test from the same mailbox. */
export function resetFixtures() {
  Object.assign(db, fresh());
  allowedImages.clear();
  settings.clear();
  reminders.clear();
  for (const o of outbox.values()) clearTimeout(o.timer);
  outbox.clear();
}

function account(id: string, name: string, color: number, position: number): Account {
  return {
    id,
    name,
    domain: id.split("@")[1]!,
    color,
    position,
    historyId: "1",
    syncedAt: Date.now(),
    syncState: "ready",
    syncError: null,
  };
}

const allowedImages = new Set<string>();
const settings = new Map<string, string>();
const reminders = new Map<string, number>();

function fixtureSearch(query: string): Thread[] {
  const from = [...query.matchAll(/from:(\S+)/g)].map((m) => m[1]!.toLowerCase());
  const text = query.replace(/from:\S+/g, "").trim().toLowerCase();
  return db.threads.filter((t) => {
    const okFrom = from.every((f) => t.lastFromEmail.toLowerCase().includes(f) || t.lastFromName.toLowerCase().includes(f));
    const okText = !text || `${t.subject} ${t.snippet} ${t.lastFromName}`.toLowerCase().includes(text);
    return okFrom && okText;
  });
}
const outbox = new Map<string, { draft: Draft; sendAt: number; summary: string; timer: ReturnType<typeof setTimeout> }>();
let nextId = 0;

function emit(name: string, detail?: unknown) {
  fixtureEvents.dispatchEvent(new CustomEvent(name, { detail }));
}

function act(t: Thread, action: Action) {
  const set = (k: "unread" | "starred" | "inInbox", v: boolean) => {
    t[k] = v;
  };
  switch (action) {
    case "archive":
      set("inInbox", false);
      set("unread", false);
      break;
    case "unarchive":
      set("inInbox", true);
      break;
    case "star":
      set("starred", true);
      break;
    case "unstar":
      set("starred", false);
      break;
    case "trash":
      set("inInbox", false);
      break;
    case "untrash":
      set("inInbox", true);
      break;
    case "markRead":
      set("unread", false);
      break;
    case "markUnread":
      set("unread", true);
      break;
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Handlers = { [C in CommandName]: (args: Args<C>) => Promise<Result<C>> | Result<C> };

const handlers: Handlers = {
  oauth_client_status: (): ClientStatus => ({ configured: db.client !== null, clientIdHint: db.client }),
  oauth_client_set: ({ clientId }) => {
    if (!clientId.endsWith(".apps.googleusercontent.com")) {
      throw { kind: "invalid", message: "A client ID ends with .apps.googleusercontent.com" };
    }
    db.client = `${clientId.slice(0, 4)}…${clientId.split(".")[0]!.slice(-4)}.apps.googleusercontent.com`;
    return { configured: true, clientIdHint: db.client };
  },
  accounts_list: () => db.accounts,
  account_connect: async () => {
    await delay(1200);
    const n = db.accounts.length;
    const id = n === 0 ? "you@kugie.app" : n === 1 ? "you@gmail.com" : `you${n}@studio.example`;
    const a = account(id, n === 0 ? "Work" : n === 1 ? "Personal" : "Studio", (n % 3) + 1, n);
    db.accounts.push(a);
    emit("accounts-changed");
    return a;
  },
  account_disconnect: ({ id }) => {
    db.accounts = db.accounts.filter((a) => a.id !== id);
    db.threads = db.threads.filter((t) => t.accountId !== id);
    emit("accounts-changed");
    return null;
  },
  account_rename: ({ id, name }) => {
    const a = db.accounts.find((x) => x.id === id);
    if (a) a.name = name;
    emit("accounts-changed");
    return null;
  },
  threads_list: ({ view, account }) =>
    db.threads
      .filter((t) => (view === "inbox" ? t.inInbox : t.starred) && (!account || t.accountId === account))
      .filter((t) => db.accounts.some((a) => a.id === t.accountId))
      .sort((a, b) => b.lastDate - a.lastDate),
  thread_get: ({ account, id }) => {
    const thread = db.threads.find((t) => t.accountId === account && t.id === id);
    if (!thread) throw { kind: "invalid", message: "This conversation is gone" };
    return {
      thread,
      messages: db.messages.filter((m) => m.accountId === account && m.threadId === id),
    };
  },
  threads_act: ({ threads, action }) => {
    for (const r of threads) {
      const t = db.threads.find((x) => x.accountId === r.account && x.id === r.id);
      if (t) act(t, action);
    }
    emit("mail-changed");
    return null;
  },
  sync_now: () => null,
  cache_stats: () => ({ messages: empty ? 0 : 12_408 }),
  message_inline_images: () => ({}),
  attachment_open: async ({ mode }) => {
    await delay(200);
    return mode === "save" ? "~/Downloads/attachment" : "/tmp/attachment";
  },
  images_allow_sender: ({ email }) => {
    allowedImages.add(email.toLowerCase());
    return null;
  },
  images_allowed: ({ email }) => allowedImages.has(email.toLowerCase()),
  contacts_search: ({ query }) => {
    const q = query.toLowerCase();
    const seen = new Map<string, { name: string; email: string }>();
    for (const m of db.messages) {
      const a = m.from;
      if (a.email.includes("@kugie.app") || a.email.includes("@gmail.com")) continue;
      if (/noreply|notifications|calendar/.test(a.email)) continue;
      if ((a.name.toLowerCase().includes(q) || a.email.includes(q)) && !seen.has(a.email)) seen.set(a.email, a);
    }
    return [...seen.values()].slice(0, 8);
  },
  compose_attach: ({ filename, mime, data }) => ({
    id: `f${nextId++}`,
    filename,
    mime: mime || "application/octet-stream",
    size: Math.floor((data.length * 3) / 4),
  }),
  compose_attach_path: ({ path }) => ({ id: `f${nextId++}`, filename: path.split("/").pop() ?? path, mime: "", size: 1024 }),
  compose_detach: () => null,
  draft_save: async ({ draft }) => {
    await delay(150);
    return draft.draftId ?? `d${nextId++}`;
  },
  draft_discard: () => null,
  send_queue: ({ draft, sendAt }) => {
    if (draft.to.length + draft.cc.length + draft.bcc.length === 0) throw { kind: "invalid", message: "Add someone to send this to." };
    const id = `o${nextId++}`;
    const at = sendAt ?? Date.now() + 10_000;
    const who = draft.to[0] ? draft.to[0].name || draft.to[0].email : "";
    const summary = `To ${who}: ${draft.subject || "(no subject)"}`;
    const timer = setTimeout(() => {
      outbox.delete(id);
      emit("outbox-sent", { id, summary, late: false, sendAt: at });
    }, Math.max(0, at - Date.now()));
    outbox.set(id, { draft, sendAt: at, summary, timer });
    return { id, sendAt: at, summary };
  },
  send_cancel: ({ id }) => {
    const o = outbox.get(id);
    if (!o) return null;
    clearTimeout(o.timer);
    outbox.delete(id);
    return o.draft;
  },
  outbox_list: () => [...outbox.entries()].map(([id, o]) => ({ id, sendAt: o.sendAt, summary: o.summary })),
  search_local: ({ query }) => fixtureSearch(query),
  search_gmail: async ({ query }) => {
    await delay(300);
    return fixtureSearch(query);
  },
  thread_remind: ({ account, id, until }) => {
    const t = db.threads.find((x) => x.accountId === account && x.id === id);
    if (t) t.inInbox = false;
    reminders.set(`${account}/${id}`, until);
    emit("mail-changed");
    return null;
  },
  thread_remind_cancel: ({ account, id }) => {
    reminders.delete(`${account}/${id}`);
    const t = db.threads.find((x) => x.accountId === account && x.id === id);
    if (t) t.inInbox = true;
    emit("mail-changed");
    return null;
  },
  reminders_list: () =>
    [...reminders.entries()].map(([k, until]) => {
      const [account, id] = k.split("/") as [string, string];
      return { account, id, until, subject: db.threads.find((t) => t.id === id)?.subject ?? "" };
    }),
  setting_get: ({ key }) => settings.get(key) ?? null,
  setting_set: ({ key, value }) => {
    settings.set(key, value);
    return null;
  },
  sender_move: ({ email, kind }) => {
    const ts = db.threads.filter((t) => t.lastFromEmail === email);
    for (const t of ts) {
      if (kind === "muted") t.inInbox = false;
      else {
        t.kind = kind;
        t.kindSource = "override";
      }
    }
    emit("mail-changed");
    return ts.length;
  },
  sender_unsubscribe: async ({ account, messageId }) => {
    const m = db.messages.find((x) => x.accountId === account && x.id === messageId);
    if (!m?.listUnsubscribe) return { how: "unavailable" };
    await delay(400);
    for (const t of db.threads.filter((t) => t.lastFromEmail === m.from.email)) t.inInbox = false;
    emit("mail-changed");
    return { how: "oneClick" };
  },
};

export async function fixtureCall<C extends CommandName>(cmd: C, args: Args<C>): Promise<Result<C>> {
  const h = handlers[cmd] as (a: Args<C>) => Promise<Result<C>> | Result<C>;
  return structuredClone(await h(args));
}
