import { stackMeta, toast } from "@comet/ui";
import type { StackKind } from "@comet/ui";
import { useEffect, useMemo, useState } from "react";
import { call } from "../lib/ipc";
import type { Thread, ThreadRef } from "../lib/types";
import { errorMessage } from "../lib/types";
import { act, plural } from "./actions";
import { type Command, useScreenCommands } from "./commands";
import { useKeys } from "./keys";
import { useSelection } from "./selection";
import { entryKey, groupBySender, type SenderGroup, type StackEntry, StackView, stackEntries } from "./StackView";

const refOf = (t: Thread): ThreadRef => ({ account: t.accountId, id: t.id });
const g0 = (e: StackEntry) => e.group.name;

export function StackScreen({
  kind,
  threads,
  onBack,
  onFollow,
  onOpenThread,
  returnKey,
  onRemind,
}: {
  kind: StackKind;
  threads: Thread[];
  onBack: () => void;
  onFollow: (account: string | null) => void;
  onOpenThread: (ref: ThreadRef, list: ThreadRef[]) => void;
  returnKey: string | null;
  onRemind: (refs: ThreadRef[]) => void;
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
        toast(`Finish unsubscribing from ${g.name} in your browser`);
      } else if (r.how === "unavailable") {
        toast(`${g.name} has no unsubscribe link. Try Mute.`);
      } else {
        toast(`Unsubscribed from ${g.name}, mail archived`);
      }
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  const mute = async (g: SenderGroup) => {
    sel.release();
    await call("sender_move", { email: g.email, kind: "muted" });
    toast(`Muted ${g.name}`, {
      action: { label: "Undo", onClick: () => void call("sender_move", { email: g.email, kind }) },
    });
  };
  const open = (i: number) => {
    const e = entries[i];
    sel.select(i);
    if (e?.type === "more") setExpanded((s) => new Set(s).add(e.group.email));
    else if (e?.type === "thread") onOpenThread(refOf(e.thread), all.map(refOf));
  };

  // Shift-selected rows: the conversations in them ("N more" rows bring nothing).
  const bulkThreads = sel.bulk ? sel.marked.flatMap((e) => (e.type === "thread" ? [e.thread] : [])) : [];
  const bulkRefs = bulkThreads.map(refOf);
  const convs = plural(bulkRefs.length, "conversation");
  const bulk = {
    archive: () => {
      sel.release();
      void act(bulkRefs, "archive", `Archived ${convs}`);
    },
    trash: () => {
      sel.release();
      void act(bulkRefs, "trash", `Moved ${convs} to Trash`);
    },
    star: () => {
      const all = bulkThreads.every((t) => t.starred);
      void act(bulkRefs, all ? "unstar" : "star", `${all ? "Unstarred" : "Starred"} ${convs}`);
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
    // Esc drops a selection first, then leaves the stack.
    escape: () => (sel.bulk ? sel.clear() : onBack()),
    enter: () => open(sel.selected),
    "#": () => sel.bulk && bulk.trash(),
    e: () => {
      if (sel.bulk) return bulk.archive();
      if (cur?.type === "thread") {
        sel.release();
        void act([refOf(cur.thread)], "archive", "Archived");
      } else if (cur?.type === "more") archiveSender(cur.group);
    },
    "shift+e": archiveAll,
    u: () => cur && void unsubscribe(cur.group),
    s: () => {
      if (sel.bulk) return bulk.star();
      if (cur?.type !== "thread") return;
      void act([refOf(cur.thread)], cur.thread.starred ? "unstar" : "star", cur.thread.starred ? "Unstarred" : "Starred");
    },
    h: () => {
      if (sel.bulk) return bulk.remind();
      if (cur?.type !== "thread") return;
      sel.release();
      onRemind([refOf(cur.thread)]);
    },
  });

  const label = stackMeta[kind].label;
  const commands: Command[] = [
    { id: "archive-all", group: "Actions", label: `Archive the ${label} stack · ${all.length}`, icon: "archive", shortcut: "⇧E", run: archiveAll },
  ];
  if (sel.bulk) {
    const allStarred = bulkThreads.every((t) => t.starred);
    commands.unshift(
      { id: "bulk-archive", group: "Actions", label: `Archive ${convs}`, icon: "archive", shortcut: "E", run: bulk.archive },
      { id: "bulk-star", group: "Actions", label: `${allStarred ? "Unstar" : "Star"} ${convs}`, icon: "star", shortcut: "S", run: bulk.star },
      { id: "bulk-remind", group: "Actions", label: `Remind me about ${convs}…`, icon: "clock", shortcut: "H", run: bulk.remind },
      { id: "bulk-trash", group: "Actions", label: `Move ${convs} to Trash`, icon: "trash", shortcut: "#", run: bulk.trash },
      { id: "bulk-clear", group: "Actions", label: "Clear selection", icon: "close", shortcut: "Esc", run: sel.clear },
    );
  } else if (cur) {
    const g = cur.group;
    if (cur.type === "thread") {
      commands.unshift(
        { id: "archive", group: "Actions", label: "Archive conversation", icon: "archive", shortcut: "E", run: () => void act([refOf(cur.thread)], "archive", "Archived") },
        { id: "remind", group: "Actions", label: "Remind me…", icon: "clock", shortcut: "H", run: () => onRemind([refOf(cur.thread)]) },
      );
    }
    commands.push(
      { id: "archive-sender", group: "Actions", label: `Archive everything from ${g.name} · ${g.threads.length}`, icon: "archive", run: () => archiveSender(g) },
      { id: "unsubscribe", group: "Actions", label: `Unsubscribe from ${g.name}`, icon: "unlink", shortcut: "U", run: () => void unsubscribe(g) },
      { id: "mute", group: "Actions", label: `Mute ${g.name}`, icon: "close", run: () => void mute(g) },
      { id: "to-person", group: "Actions", label: `${g.name} is a person: move to conversations`, icon: "mail", run: () => void call("sender_move", { email: g.email, kind: "person" }).then(() => toast(`${g.name} now lands in your conversations`)) },
    );
  }
  useScreenCommands({
    context: sel.bulk ? [`${convs} selected`] : cur?.type === "thread" ? [g0(cur), cur.thread.subject] : cur ? [cur.group.name] : [label],
    commands,
  });

  return (
    <StackView
      kind={kind}
      groups={groups}
      entries={entries}
      selected={sel.selected}
      inRange={sel.inRange}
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
