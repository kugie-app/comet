import { useCallback, useEffect, useMemo, useState } from "react";
import { call } from "../lib/ipc";
import type { ThreadRef } from "../lib/types";
import { act, plural, undo } from "./actions";
import { chipAccount, groupInbox, useAccounts, useSyncProgress, useThreads } from "./data";
import { Footer, type Hint } from "./Footer";
import { InboxView, type InboxItem, itemKey } from "./InboxView";
import { useKeys } from "./keys";
import { TitleBar } from "./TitleBar";

const INBOX_HINTS: Hint[] = [
  { keys: ["J", "K"], label: "move" },
  { keys: ["E"], label: "archive" },
  { keys: ["⇧E"], label: "archive stack" },
  { keys: ["S"], label: "star" },
];

export function Shell() {
  const { accounts } = useAccounts();
  const [tab, setTab] = useState<"inbox" | "starred">("inbox");
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const { threads } = useThreads(tab, pinnedId);
  const progress = useSyncProgress();
  const [cached, setCached] = useState<number | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    call("cache_stats").then((s) => setCached(s.messages), () => {});
  }, [threads]);

  // Sync when the window comes back to the front.
  useEffect(() => {
    const on = () => void call("sync_now").catch(() => {});
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);

  const { people, stacks } = useMemo(() => {
    if (!threads) return { people: [], stacks: [] };
    if (tab === "starred") return { people: threads, stacks: [] };
    return groupInbox(threads);
  }, [threads, tab]);

  const items: InboxItem[] = useMemo(
    () => [
      ...people.map((thread) => ({ type: "thread" as const, thread })),
      ...stacks.map((stack) => ({ type: "stack" as const, stack })),
    ],
    [people, stacks],
  );

  // Keep the selection on the same item across reloads; if it left, stay at the same index.
  const selected = useMemo(() => {
    if (items.length === 0) return -1;
    const byKey = selectedKey ? items.findIndex((i) => itemKey(i) === selectedKey) : -1;
    if (byKey >= 0) return byKey;
    return Math.min(selectedIndex, items.length - 1);
  }, [items, selectedKey, selectedIndex]);

  const select = useCallback(
    (i: number) => {
      const item = items[i];
      if (!item) return;
      setSelectedIndex(i);
      setSelectedKey(itemKey(item));
    },
    [items],
  );

  const current = items[selected];
  const chipAccounts = (accounts ?? []).map(chipAccount);
  const pinned = chipAccounts.find((a) => a.id === pinnedId) ?? null;
  const following =
    current?.type === "thread" ? (chipAccounts.find((a) => a.id === current.thread.accountId) ?? null) : null;

  const refsOf = (item: InboxItem | undefined): ThreadRef[] =>
    !item
      ? []
      : item.type === "thread"
        ? [{ account: item.thread.accountId, id: item.thread.id }]
        : item.stack.threads.map((t) => ({ account: t.accountId, id: t.id }));

  const leave = () => {
    // The selected row is about to disappear: keep the cursor at this index.
    setSelectedKey(null);
    setSelectedIndex(selected);
  };

  const keys: Record<string, () => void> = {
    j: () => select(Math.min(selected + 1, items.length - 1)),
    arrowdown: () => select(Math.min(selected + 1, items.length - 1)),
    k: () => select(Math.max(selected - 1, 0)),
    arrowup: () => select(Math.max(selected - 1, 0)),
    e: () => {
      if (current?.type !== "thread") return;
      leave();
      void act(refsOf(current), tab === "starred" ? "unstar" : "archive", tab === "starred" ? "Unstarred" : "Archived");
    },
    "shift+e": () => {
      if (current?.type !== "stack") return;
      const refs = refsOf(current);
      leave();
      void act(refs, "archive", `Archived ${plural(refs.length, current.stack.kind === "newsletters" ? "newsletter" : "message")}`);
    },
    s: () => {
      if (current?.type !== "thread") return;
      void act(refsOf(current), current.thread.starred ? "unstar" : "star", current.thread.starred ? "Unstarred" : "Starred");
    },
    "#": () => {
      if (!current) return;
      leave();
      void act(refsOf(current), "trash", current.type === "stack" ? `Moved ${plural(current.stack.threads.length, "message")} to Trash` : "Moved to Trash");
    },
    u: () => {
      if (current?.type !== "thread") return;
      void act(refsOf(current), current.thread.unread ? "markRead" : "markUnread");
    },
    z: () => void undo(),
    "ctrl+0": () => setPinnedId(null),
  };
  for (const a of accounts ?? []) {
    if (a.position < 9) keys[`ctrl+${a.position + 1}`] = () => setPinnedId(a.id);
  }
  useKeys(keys);

  return (
    <div className="flex h-full flex-col bg-panel">
      <TitleBar
        accounts={chipAccounts}
        current={following}
        pinned={pinned}
        onChip={() => setPinnedId(pinned ? null : (following?.id ?? null))}
        tab={tab}
        inboxCount={tab === "inbox" ? people.filter((t) => t.unread).length + people.filter((t) => !t.unread).length : 0}
        onTab={(t) => {
          setTab(t);
          setSelectedKey(null);
          setSelectedIndex(0);
        }}
        onSearch={() => {}}
      />
      {threads === null || accounts === null ? (
        <div className="flex-1" />
      ) : (
        <InboxView
          people={people}
          stacks={stacks}
          accounts={accounts}
          pinned={!!pinned}
          selected={selected}
          onSelect={select}
          onOpen={select}
          starredView={tab === "starred"}
        />
      )}
      <Footer hints={INBOX_HINTS} cached={cached} progress={progress} />
    </div>
  );
}
