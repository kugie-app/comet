import type { ChipAccount, StackKind } from "@comet/ui";
import { stackMeta, toast } from "@comet/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { call, inTauri, listen } from "../lib/ipc";
import type { Account, Draft, OutboxFailed, OutboxSent, Thread, ThreadRef } from "../lib/types";
import { errorMessage } from "../lib/types";
import { act, plural, undo } from "./actions";
import { chipAccount, groupInbox, useAccounts, useSyncProgress, useThreads } from "./data";
import { Footer, type Hint } from "./Footer";
import { InboxView, type InboxItem, itemKey } from "./InboxView";
import { useKeys } from "./keys";
import { useSelection } from "./selection";
import { entryKey, groupBySender, type SenderGroup, StackView, stackEntries } from "./StackView";
import { ComposerDialog } from "./compose/Composer";
import { emptyDraft } from "./compose/draft";
import { ThreadScreen } from "./ThreadScreen";
import { TitleBar } from "./TitleBar";

export type ListRoute = { name: "inbox" } | { name: "stack"; kind: StackKind };
export type Route = ListRoute | { name: "thread"; ref: ThreadRef; list: ThreadRef[]; back: ListRoute };

const INBOX_HINTS: Hint[] = [
  { keys: ["J", "K"], label: "move" },
  { keys: ["E"], label: "archive" },
  { keys: ["⇧E"], label: "archive stack" },
  { keys: ["S"], label: "star" },
];

const STACK_HINTS: Hint[] = [
  { keys: ["J", "K"], label: "move" },
  { keys: ["E"], label: "archive" },
  { keys: ["⇧E"], label: "archive all" },
  { keys: ["U"], label: "unsubscribe sender" },
];

/** Fixture mode only: `?stack=<kind>` or `?thread=<account>/<id>` opens a screen on load, for screenshots. */
function initialRoute(): Route {
  if (inTauri) return { name: "inbox" };
  const q = new URLSearchParams(window.location.search);
  const thread = q.get("thread");
  if (thread) {
    const [account, id] = thread.split("/") as [string, string];
    return { name: "thread", ref: { account, id }, list: [], back: { name: "inbox" } };
  }
  const kind = q.get("stack");
  return kind ? { name: "stack", kind: kind as StackKind } : { name: "inbox" };
}

const THREAD_HINTS: Hint[] = [
  { keys: ["R", "F"], label: "reply · forward" },
  { keys: ["E"], label: "archive" },
  { keys: ["I"], label: "load images" },
  { keys: ["Esc"], label: "back to inbox" },
];

/** Fixture mode only: `?compose=demo` opens the composer as Paper shows it. */
function fixtureDraft(): Draft | null {
  if (inTauri || new URLSearchParams(window.location.search).get("compose") !== "demo") return null;
  return {
    ...emptyDraft("you@kugie.app"),
    to: [{ name: "Rani Kusuma", email: "rani@kusuma.example" }],
    subject: "Comet beta: want to try it this week?",
    html: "<p>Hi Rani,</p><p>We just opened the Comet beta. It's the mail client I mentioned on Thursday: people first, everything else in stacks, and it runs entirely on your Mac.</p><p>If you have 10 minutes this week, I'd love to watch you set it up</p>",
    draftId: "d-demo",
  };
}

const refOf = (t: Thread): ThreadRef => ({ account: t.accountId, id: t.id });

export function Shell() {
  const { accounts } = useAccounts();
  const [tab, setTab] = useState<"inbox" | "starred">("inbox");
  const [route, setRoute] = useState<Route>(initialRoute);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const { threads } = useThreads(tab, pinnedId);
  const progress = useSyncProgress();
  const [cached, setCached] = useState<number | null>(null);
  const [following, setFollowing] = useState<string | null>(null);

  useEffect(() => {
    call("cache_stats").then((s) => setCached(s.messages), () => {});
  }, [threads]);

  useEffect(() => {
    const on = () => void call("sync_now").catch(() => {});
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);

  const threadAccount = route.name === "thread" ? route.ref.account : null;
  useEffect(() => {
    if (threadAccount) setFollowing(threadAccount);
  }, [threadAccount]);

  const chipAccounts = (accounts ?? []).map(chipAccount);
  const pinned = chipAccounts.find((a) => a.id === pinnedId) ?? null;
  const current: ChipAccount | null = chipAccounts.find((a) => a.id === following) ?? null;

  const [composing, setComposing] = useState<Draft | null>(fixtureDraft);
  const compose = useCallback((d: Draft) => setComposing({ ...d }), []);

  useEffect(() => {
    const offs = [
      listen<OutboxSent>("outbox-sent", (e) =>
        toast(e.late ? `Sent late: ${e.summary}. It was due while Comet was closed.` : "Sent"),
      ),
      listen<OutboxFailed>("outbox-failed", (e) => {
        const draft = e.draft ? (JSON.parse(e.draft) as Draft) : null;
        toast(`Couldn't send. ${e.error}`, {
          duration: Infinity,
          action: draft ? { label: "Open", onClick: () => compose(draft) } : undefined,
        });
      }),
    ];
    return () => offs.forEach((p) => void p.then((f) => f()));
  }, [compose]);

  const globalKeys: Record<string, () => void> = {
    z: () => void undo(),
    c: () => {
      const account = pinnedId ?? following ?? accounts?.[0]?.id;
      if (account) compose(emptyDraft(account));
    },
    "ctrl+0": () => setPinnedId(null),
  };
  for (const a of accounts ?? []) {
    if (a.position < 9) globalKeys[`ctrl+${a.position + 1}`] = () => setPinnedId(a.id);
  }
  useKeys(globalKeys);

  const openThread = useCallback(
    (ref: ThreadRef, list: ThreadRef[]) =>
      setRoute((r) => ({ name: "thread", ref, list, back: r.name === "thread" ? r.back : r })),
    [],
  );
  // Coming back to a list puts the cursor on the conversation or stack you left from.
  const [returnKey, setReturnKey] = useState<string | null>(null);
  const back = useCallback(
    () =>
      setRoute((r) => {
        if (r.name === "thread") {
          setReturnKey(`${r.ref.account}/${r.ref.id}`);
          return r.back;
        }
        if (r.name === "stack") setReturnKey(`stack/${r.kind}`);
        return { name: "inbox" };
      }),
    [],
  );
  const accountName = (id: string) => accounts?.find((a) => a.id === id)?.name ?? id;

  const people = useMemo(() => (threads ? groupInbox(threads).people : []), [threads]);
  const ready = threads !== null && accounts !== null;

  return (
    <div className="flex h-full flex-col bg-panel">
      <TitleBar
        accounts={chipAccounts}
        current={current}
        pinned={pinned}
        onChip={() => setPinnedId(pinned ? null : (current?.id ?? null))}
        tab={tab}
        inboxCount={tab === "inbox" ? people.length : 0}
        onTab={(t) => {
          setTab(t);
          setRoute({ name: "inbox" });
        }}
        onSearch={() => {}}
      />
      {!ready ? (
        <div className="flex-1" />
      ) : route.name === "thread" ? (
        <ThreadScreen
          threadRef={route.ref}
          list={route.list}
          crumb={route.back.name === "stack" ? stackMeta[route.back.kind].label : tab === "starred" ? "Starred" : "Inbox"}
          accountName={accountName}
          onNavigate={(ref) => setRoute((r) => (r.name === "thread" ? { ...r, ref } : r))}
          onBack={back}
          accounts={accounts}
          onCompose={compose}
        />
      ) : route.name === "stack" ? (
        <StackScreen
          kind={route.kind}
          threads={threads}
          onBack={back}
          onFollow={setFollowing}
          onOpenThread={openThread}
          returnKey={returnKey}
        />
      ) : (
        <InboxScreen
          threads={threads}
          accounts={accounts}
          starred={tab === "starred"}
          pinned={!!pinned}
          onOpenStack={(kind) => setRoute({ name: "stack", kind })}
          onFollow={setFollowing}
          onOpenThread={openThread}
          returnKey={returnKey}
        />
      )}
      {composing && accounts && (
        <ComposerDialog
          key={composing.draftId ?? JSON.stringify(composing).length}
          initial={composing}
          accounts={accounts}
          onClose={() => setComposing(null)}
          reopen={compose}
        />
      )}
      <Footer hints={route.name === "thread" ? THREAD_HINTS : route.name === "stack" ? STACK_HINTS : INBOX_HINTS} cached={cached} progress={progress} />
    </div>
  );
}

function InboxScreen({
  threads,
  accounts,
  starred,
  pinned,
  onOpenStack,
  onFollow,
  onOpenThread,
  returnKey,
}: {
  threads: Thread[];
  accounts: Account[];
  starred: boolean;
  pinned: boolean;
  onOpenStack: (kind: StackKind) => void;
  onFollow: (account: string | null) => void;
  onOpenThread: (ref: ThreadRef, list: ThreadRef[]) => void;
  returnKey: string | null;
}) {
  const { people, stacks } = useMemo(
    () => (starred ? { people: threads, stacks: [] } : groupInbox(threads)),
    [threads, starred],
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

  useKeys({
    j: sel.next,
    arrowdown: sel.next,
    k: sel.prev,
    arrowup: sel.prev,
    enter: () => open(sel.selected),
    e: () => {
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
      if (cur?.type !== "thread") return;
      void act(refs(cur), cur.thread.starred ? "unstar" : "star", cur.thread.starred ? "Unstarred" : "Starred");
    },
    "#": () => {
      if (!cur) return;
      const r = refs(cur);
      sel.release();
      void act(r, "trash", r.length > 1 ? `Moved ${plural(r.length, "message")} to Trash` : "Moved to Trash");
    },
    u: () => {
      if (cur?.type !== "thread") return;
      void act(refs(cur), cur.thread.unread ? "markRead" : "markUnread");
    },
  });

  return (
    <InboxView
      people={people}
      stacks={stacks}
      accounts={accounts}
      pinned={pinned}
      selected={sel.selected}
      onSelect={sel.select}
      onOpen={open}
      starredView={starred}
    />
  );
}

function StackScreen({
  kind,
  threads,
  onBack,
  onFollow,
  onOpenThread,
  returnKey,
}: {
  kind: StackKind;
  threads: Thread[];
  onBack: () => void;
  onFollow: (account: string | null) => void;
  onOpenThread: (ref: ThreadRef, list: ThreadRef[]) => void;
  returnKey: string | null;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const groups = useMemo(() => groupBySender(threads.filter((t) => t.kind === kind)), [threads, kind]);
  const entries = useMemo(() => stackEntries(groups, expanded), [groups, expanded]);
  const sel = useSelection(entries, entryKey, returnKey);
  const cur = sel.current;

  useEffect(() => {
    onFollow(cur?.type === "thread" ? cur.thread.accountId : null);
  }, [cur, onFollow]);

  const all = groups.flatMap((g) => g.threads);
  const archiveAll = () => {
    if (all.length === 0) return;
    void act(all.map(refOf), "archive", `Archived ${plural(all.length, "message")}`);
    onBack();
  };
  const archiveSender = (g: SenderGroup) => {
    sel.release();
    void act(g.threads.map(refOf), "archive", `Archived ${plural(g.threads.length, "message")} from ${g.name}`);
  };
  const unsubscribe = async (g: SenderGroup) => {
    const t = g.threads.find((x) => x.unsubscribeId);
    if (!t?.unsubscribeId) return mute(g);
    sel.release();
    try {
      const r = await call("sender_unsubscribe", { account: t.accountId, messageId: t.unsubscribeId });
      if (r.how === "openPage") {
        const { openUrl } = await import("../lib/open");
        await openUrl(r.url);
        toast(`${g.name} asks you to finish on their page. Opened it in your browser.`);
      } else if (r.how === "unavailable") {
        toast(`${g.name} has no unsubscribe link. Mute them instead.`);
      } else {
        toast(`Unsubscribed from ${g.name} and archived their mail`);
      }
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  const mute = async (g: SenderGroup) => {
    sel.release();
    await call("sender_move", { email: g.email, kind: "muted" });
    toast(`Muted ${g.name}. New mail from them skips the inbox.`, {
      action: { label: "Undo", onClick: () => void call("sender_move", { email: g.email, kind }) },
    });
  };
  const open = (i: number) => {
    const e = entries[i];
    sel.select(i);
    if (e?.type === "more") setExpanded((s) => new Set(s).add(e.group.email));
    else if (e?.type === "thread") onOpenThread(refOf(e.thread), all.map(refOf));
  };

  useKeys({
    j: sel.next,
    arrowdown: sel.next,
    k: sel.prev,
    arrowup: sel.prev,
    escape: onBack,
    enter: () => open(sel.selected),
    e: () => {
      if (cur?.type === "thread") {
        sel.release();
        void act([refOf(cur.thread)], "archive", "Archived");
      } else if (cur?.type === "more") archiveSender(cur.group);
    },
    "shift+e": archiveAll,
    u: () => cur && void unsubscribe(cur.group),
    s: () => cur?.type === "thread" && void act([refOf(cur.thread)], cur.thread.starred ? "unstar" : "star", cur.thread.starred ? "Unstarred" : "Starred"),
  });

  return (
    <StackView
      kind={kind}
      groups={groups}
      entries={entries}
      selected={sel.selected}
      onSelect={sel.select}
      onOpen={open}
      onBack={onBack}
      onArchiveAll={archiveAll}
      onArchiveSender={archiveSender}
      onUnsubscribe={(g) => void unsubscribe(g)}
      onMute={(g) => void mute(g)}
    />
  );
}
