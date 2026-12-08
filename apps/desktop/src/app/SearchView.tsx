import { ConversationRow } from "@comet/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "../lib/ipc";
import { rowTime } from "../lib/time";
import type { Thread, ThreadRef } from "../lib/types";
import { act } from "./actions";
import { useScreenCommands } from "./commands";
import { threadSender } from "./data";
import { useKeys } from "./keys";
import { useSelection } from "./selection";

const key = (t: Thread) => `${t.accountId}/${t.id}`;
const refOf = (t: Thread): ThreadRef => ({ account: t.accountId, id: t.id });

/** Results for a query: the local cache at once, then anything older from Gmail. */
export function SearchView({
  query,
  returnKey,
  onOpenThread,
  onBack,
  onRemind,
}: {
  query: string;
  returnKey: string | null;
  onOpenThread: (ref: ThreadRef, list: ThreadRef[]) => void;
  onBack: () => void;
  onRemind: (refs: ThreadRef[]) => void;
}) {
  const [local, setLocal] = useState<Thread[] | null>(null);
  const [remote, setRemote] = useState<Thread[] | null>(null);
  const [remoteError, setRemoteError] = useState(false);
  useEffect(() => {
    let live = true;
    setLocal(null);
    setRemote(null);
    setRemoteError(false);
    call("search_local", { query }).then((r) => live && setLocal(r), () => live && setLocal([]));
    call("search_gmail", { query }).then(
      (r) => live && setRemote(r),
      () => live && setRemoteError(true),
    );
    return () => {
      live = false;
    };
  }, [query]);

  const results = useMemo(() => {
    const seen = new Set<string>();
    const out: Thread[] = [];
    for (const t of [...(local ?? []), ...(remote ?? [])]) {
      if (seen.has(key(t))) continue;
      seen.add(key(t));
      out.push(t);
    }
    return out;
  }, [local, remote]);
  const sel = useSelection(results, key, returnKey);
  const cur = sel.current;
  const open = (i: number) => {
    const t = results[i];
    sel.select(i);
    if (t) onOpenThread(refOf(t), results.map(refOf));
  };
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [sel.selected]);

  useKeys({
    j: sel.next,
    arrowdown: sel.next,
    k: sel.prev,
    arrowup: sel.prev,
    enter: () => open(sel.selected),
    escape: onBack,
    e: () => cur && cur.inInbox && void act([refOf(cur)], "archive", "Archived"),
    s: () => cur && void act([refOf(cur)], cur.starred ? "unstar" : "star", cur.starred ? "Unstarred" : "Starred"),
    h: () => cur && onRemind([refOf(cur)]),
  });
  useScreenCommands({
    context: cur ? [threadSender(cur), cur.subject] : null,
    commands: cur
      ? [
          { id: "open", group: "Actions", label: "Open conversation", icon: "mail", shortcut: "↵", run: () => open(sel.selected) },
          { id: "star", group: "Actions", label: cur.starred ? "Unstar" : "Star", icon: "star", shortcut: "S", run: () => void act([refOf(cur)], cur.starred ? "unstar" : "star") },
          { id: "remind", group: "Actions", label: "Remind me…", icon: "clock", shortcut: "H", run: () => onRemind([refOf(cur)]) },
        ]
      : [],
  });

  const searching = remote === null && !remoteError;
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto pt-7 pb-6">
      <div className="column flex flex-col">
        <div className="flex items-baseline justify-between gap-4 pb-5">
          <h1 className="text-title font-medium text-ink">
            <span className="text-ink-faint">Results for</span> “{query}”
          </h1>
          <span className="shrink-0 text-meta text-ink-faint">
            {local === null
              ? "Searching…"
              : `${results.length} ${results.length === 1 ? "conversation" : "conversations"}${searching ? " · searching Gmail…" : remoteError ? " · offline, this Mac only" : ""}`}
          </span>
        </div>
        <div role="listbox" aria-label="Results" className="flex flex-col">
          {results.map((t, i) => (
            <ConversationRow
              key={key(t)}
              sender={threadSender(t)}
              count={t.messageCount}
              subject={t.subject}
              snippet={t.snippet}
              time={rowTime(t.lastDate)}
              unread={t.unread}
              starred={t.starred}
              selected={sel.selected === i}
              onSelect={() => sel.selected !== i && sel.select(i)}
              onOpen={() => open(i)}
            />
          ))}
          {local !== null && !searching && results.length === 0 && (
            <div className="px-3 py-10 text-center text-ui text-ink-faint">Nothing matches “{query}”.</div>
          )}
        </div>
      </div>
    </div>
  );
}
