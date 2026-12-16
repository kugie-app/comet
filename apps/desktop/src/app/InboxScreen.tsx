import { stackMeta } from "@comet/ui";
import type { StackKind } from "@comet/ui";
import { useEffect, useMemo, useState } from "react";
import type { Account, Thread, ThreadRef } from "../lib/types";
import { act, plural } from "./actions";
import { addressLabel, useAddressPrefs } from "./addresses";
import { type Command, useScreenCommands } from "./commands";
import { groupInbox, threadSender } from "./data";
import { InboxView, type InboxItem, itemKey } from "./InboxView";
import { useKeys } from "./keys";
import { useSelection } from "./selection";

const refOf = (t: Thread): ThreadRef => ({ account: t.accountId, id: t.id });

export function InboxScreen({
  threads,
  accounts,
  starred,
  pinned,
  onOpenStack,
  onFollow,
  onOpenThread,
  returnKey,
  onRemind,
}: {
  threads: Thread[];
  accounts: Account[];
  starred: boolean;
  pinned: boolean;
  onOpenStack: (kind: StackKind) => void;
  onFollow: (account: string | null) => void;
  onOpenThread: (ref: ThreadRef, list: ThreadRef[]) => void;
  returnKey: string | null;
  onRemind: (refs: ThreadRef[]) => void;
}) {
  const prefs = useAddressPrefs();
  // Addresses mail in this list came in on (groups, aliases), most used first.
  const addresses = useMemo(() => {
    const seen = new Map<string, { via: NonNullable<Thread["via"]>; n: number }>();
    for (const t of threads) if (t.via) seen.set(t.via.email, { via: t.via, n: (seen.get(t.via.email)?.n ?? 0) + 1 });
    return [...seen.values()].sort((a, b) => b.n - a.n).map((x) => x.via);
  }, [threads]);
  const [only, setOnly] = useState<string | null>(null);
  const address = only && addresses.some((a) => a.email === only) ? only : null;
  const onlyVia = addresses.find((a) => a.email === address);
  const shown = useMemo(() => (address ? threads.filter((t) => t.via?.email === address) : threads), [threads, address]);
  const nextAddress = () => {
    const i = addresses.findIndex((a) => a.email === address);
    setOnly(i + 1 < addresses.length ? addresses[i + 1].email : null);
  };
  const { people, stacks } = useMemo(
    () => (starred ? { people: shown, stacks: [] } : groupInbox(shown)),
    [shown, starred],
  );
  const items: InboxItem[] = useMemo(
    () => [
      ...people.map((thread) => ({ type: "thread" as const, thread })),
      ...stacks.map((stack) => ({ type: "stack" as const, stack })),
    ],
    [people, stacks],
  );
  const sel = useSelection(items, itemKey, returnKey);
  const cur = sel.current;

  useEffect(() => {
    onFollow(cur?.type === "thread" ? cur.thread.accountId : null);
  }, [cur, onFollow]);

  const refs = (item: InboxItem | undefined): ThreadRef[] =>
    !item ? [] : item.type === "thread" ? [refOf(item.thread)] : item.stack.threads.map(refOf);

  const open = (i: number) => {
    const item = items[i];
    sel.select(i);
    if (item?.type === "stack") onOpenStack(item.stack.kind);
    else if (item?.type === "thread") onOpenThread(refOf(item.thread), people.map(refOf));
  };

  // Shift-selected rows: every conversation in them (a stack row brings its whole stack).
  const bulkRefs = sel.bulk ? sel.marked.flatMap(refs) : [];
  const bulkThreads = sel.bulk ? sel.marked.flatMap((i) => (i.type === "thread" ? [i.thread] : i.stack.threads)) : [];
  const n = bulkRefs.length;
  const convs = plural(n, "conversation");
  const bulk = {
    archive: () => {
      sel.release();
      void act(bulkRefs, starred ? "unstar" : "archive", `${starred ? "Unstarred" : "Archived"} ${convs}`);
    },
    trash: () => {
      sel.release();
      void act(bulkRefs, "trash", `Moved ${convs} to Trash`);
    },
    star: () => {
      const all = bulkThreads.every((t) => t.starred);
      void act(bulkRefs, all ? "unstar" : "star", `${all ? "Unstarred" : "Starred"} ${convs}`);
    },
    read: () => void act(bulkRefs, "markRead", `Marked ${convs} as read`),
    toggleRead: () => {
      const anyUnread = bulkThreads.some((t) => t.unread);
      void act(bulkRefs, anyUnread ? "markRead" : "markUnread", `Marked ${convs} as ${anyUnread ? "read" : "unread"}`);
    },
    remind: () => {
      sel.release();
      onRemind(bulkRefs);
    },
  };

  useKeys({
    j: sel.next,
    arrowdown: sel.next,
    k: sel.prev,
    arrowup: sel.prev,
    "shift+j": sel.extendNext,
    "shift+arrowdown": sel.extendNext,
    "shift+k": sel.extendPrev,
    "shift+arrowup": sel.extendPrev,
    escape: sel.clear,
    enter: () => open(sel.selected),
    e: () => {
      if (sel.bulk) return bulk.archive();
      if (cur?.type !== "thread") return;
      sel.release();
      void act(refs(cur), starred ? "unstar" : "archive", starred ? "Unstarred" : "Archived");
    },
    "shift+e": () => {
      if (cur?.type !== "stack") return;
      const r = refs(cur);
      sel.release();
      void act(r, "archive", `Archived ${plural(r.length, "message")}`);
    },
    s: () => {
      if (sel.bulk) return bulk.star();
      if (cur?.type !== "thread") return;
      void act(refs(cur), cur.thread.starred ? "unstar" : "star", cur.thread.starred ? "Unstarred" : "Starred");
    },
    "#": () => {
      if (sel.bulk) return bulk.trash();
      if (!cur) return;
      const r = refs(cur);
      sel.release();
      void act(r, "trash", r.length > 1 ? `Moved ${plural(r.length, "message")} to Trash` : "Moved to Trash");
    },
    u: () => {
      if (sel.bulk) return bulk.toggleRead();
      if (cur?.type !== "thread") return;
      void act(refs(cur), cur.thread.unread ? "markRead" : "markUnread");
    },
    "shift+u": () => {
      if (sel.bulk) return bulk.read();
      if (cur?.type === "thread") void act(refs(cur), "markRead", "Marked as read");
    },
    h: () => {
      if (sel.bulk) return bulk.remind();
      if (cur?.type !== "thread") return;
      sel.release();
      onRemind(refs(cur));
    },
    "shift+a": () => addresses.length > 0 && nextAddress(),
  });

  const commands: Command[] = [];
  if (sel.bulk) {
    const allStarred = bulkThreads.every((t) => t.starred);
    const anyUnread = bulkThreads.some((t) => t.unread);
    commands.push(
      { id: "bulk-archive", group: "Actions", label: `${starred ? "Unstar" : "Archive"} ${convs}`, icon: "archive", shortcut: "E", run: bulk.archive },
      { id: "bulk-star", group: "Actions", label: `${allStarred ? "Unstar" : "Star"} ${convs}`, icon: "star", shortcut: "S", run: bulk.star },
      { id: "bulk-read", group: "Actions", label: `Mark ${convs} as ${anyUnread ? "read" : "unread"}`, icon: anyUnread ? "check" : "mail", shortcut: "U", run: bulk.toggleRead },
      { id: "bulk-remind", group: "Actions", label: `Remind me about ${convs}…`, icon: "clock", shortcut: "H", run: bulk.remind },
      { id: "bulk-trash", group: "Actions", label: `Move ${convs} to Trash`, icon: "trash", shortcut: "#", run: bulk.trash },
      { id: "bulk-clear", group: "Actions", label: "Clear selection", icon: "close", shortcut: "Esc", run: sel.clear },
    );
  } else if (cur?.type === "thread") {
    const t = cur.thread;
    commands.push(
      { id: "open", group: "Actions", label: "Open conversation", icon: "mail", shortcut: "↵", run: () => open(sel.selected) },
      {
        id: "archive",
        group: "Actions",
        label: starred ? "Unstar conversation" : "Archive conversation",
        icon: "archive",
        shortcut: "E",
        run: () => void act(refs(cur), starred ? "unstar" : "archive", starred ? "Unstarred" : "Archived"),
      },
      { id: "star", group: "Actions", label: t.starred ? "Unstar" : "Star", icon: "star", shortcut: "S", run: () => void act(refs(cur), t.starred ? "unstar" : "star") },
      { id: "read", group: "Actions", label: "Mark as read and keep in inbox", icon: "check", shortcut: "⇧U", run: () => void act(refs(cur), "markRead", "Marked as read") },
      { id: "unread", group: "Actions", label: "Mark as unread", icon: "mail", shortcut: "U", run: () => void act(refs(cur), "markUnread") },
      { id: "remind", group: "Actions", label: "Remind me…", icon: "clock", shortcut: "H", run: () => onRemind(refs(cur)) },
      { id: "trash", group: "Actions", label: "Move to Trash", icon: "trash", shortcut: "#", run: () => void act(refs(cur), "trash", "Moved to Trash") },
    );
  }
  for (const st of stacks) {
    const selectedStack = cur?.type === "stack" && cur.stack.kind === st.kind;
    commands.push({
      id: `archive-${st.kind}`,
      group: "Actions",
      label: `Archive the ${stackMeta[st.kind].label} stack · ${st.threads.length}`,
      icon: stackMeta[st.kind].icon,
      shortcut: selectedStack ? "⇧E" : undefined,
      run: () => void act(st.threads.map(refOf), "archive", `Archived ${plural(st.threads.length, "message")}`),
    });
  }
  if (address) {
    commands.push({ id: "addr-all", group: "Mail", label: "Show mail to every address", icon: "inbox", shortcut: "⇧A", run: () => setOnly(null) });
  }
  for (const a of addresses) {
    if (a.email === address) continue;
    commands.push({ id: `addr-${a.email}`, group: "Mail", label: `Only mail to ${addressLabel(a, prefs)} (${a.email})`, icon: "mail", run: () => setOnly(a.email) });
  }
  useScreenCommands({
    context: sel.bulk ? [`${convs} selected`] : cur?.type === "thread" ? [threadSender(cur.thread), cur.thread.subject] : cur?.type === "stack" ? [stackMeta[cur.stack.kind].label] : null,
    commands,
  });

  return (
    <InboxView
      people={people}
      stacks={stacks}
      accounts={accounts}
      pinned={pinned}
      selected={sel.selected}
      inRange={sel.inRange}
      onSelect={sel.select}
      onOpen={open}
      starredView={starred}
      prefs={prefs}
      onlyAddress={onlyVia ? addressLabel(onlyVia, prefs) : undefined}
    />
  );
}

