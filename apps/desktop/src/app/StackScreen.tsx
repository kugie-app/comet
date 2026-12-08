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
    h: () => {
      if (cur?.type !== "thread") return;
      sel.release();
      onRemind([refOf(cur.thread)]);
    },
  });

  const label = stackMeta[kind].label;
  const commands: Command[] = [
    { id: "archive-all", group: "Actions", label: `Archive the ${label} stack · ${all.length}`, icon: "archive", shortcut: "⇧E", run: archiveAll },
  ];
  if (cur) {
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
    context: cur?.type === "thread" ? [g0(cur), cur.thread.subject] : cur ? [cur.group.name] : [label],
    commands,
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
