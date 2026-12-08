import { ConversationRow, StackRow } from "@comet/ui";
import { useEffect, useRef } from "react";
import { ago, longDate, rowTime } from "../lib/time";
import type { Account, Thread } from "../lib/types";
import type { Stack } from "./data";
import { senderSummary, threadSender } from "./data";

export type InboxItem = { type: "thread"; thread: Thread } | { type: "stack"; stack: Stack };

export function itemKey(i: InboxItem) {
  return i.type === "thread" ? `${i.thread.accountId}/${i.thread.id}` : `stack/${i.stack.kind}`;
}

function headline(people: number, accounts: number, pinned: boolean) {
  const who = people === 0 ? "No one is waiting on you" : people === 1 ? "1 person is waiting on you" : `${people} people are waiting on you`;
  return { who, where: !pinned && accounts > 1 ? `across ${accounts} accounts` : null };
}

// Paper: 01 Inbox (a3O). Conversations on top, stacks below, in the 680 column.
export function InboxView({
  people,
  stacks,
  accounts,
  pinned,
  selected,
  inRange = () => false,
  onSelect,
  onOpen,
  starredView,
}: {
  people: Thread[];
  stacks: Stack[];
  accounts: Account[];
  pinned: boolean;
  selected: number;
  /** Rows in a Shift-selected range. */
  inRange?: (i: number) => boolean;
  onSelect: (i: number) => void;
  onOpen: (i: number) => void;
  starredView?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector("[data-cursor]")?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  // Rows in a Shift range share the selected look; the cursor row alone keeps its key hints.
  const marked = (i: number) =>
    inRange(i) && selected !== i ? { className: "bg-selected", "aria-selected": true as const } : {};
  const { who, where } = headline(people.length, accounts.length, pinned);
  const synced = Math.max(0, ...accounts.map((a) => a.syncedAt ?? 0));
  const syncing = accounts.some((a) => a.syncState === "initial");
  const failing = accounts.find((a) => a.syncState === "error");
  const totalStack = stacks.reduce((n, s) => n + s.threads.length, 0);

  return (
    <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto pt-7 pb-6">
      <div className="column flex flex-col">
        <div className="flex items-baseline justify-between gap-4 pb-5">
          <h1 className="text-title font-medium text-ink">
            {starredView ? "Starred" : who}{" "}
            {!starredView && where && <span className="text-ink-faint">{where}</span>}
          </h1>
          <span className="shrink-0 text-meta text-ink-faint">
            {longDate()} · {syncing ? "syncing…" : `synced ${ago(synced || null)}`}
          </span>
        </div>
        {failing && (
          <div className="mb-3 rounded-control border border-danger/25 bg-danger/[0.06] px-3 py-2 text-meta text-ink-2">
            <span className="font-medium text-danger">{failing.name}</span> isn't syncing: {failing.syncError}
          </div>
        )}
        <div role="listbox" aria-label="Conversations" aria-multiselectable className="flex flex-col">
          {people.map((t, i) => (
            <ConversationRow
              key={`${t.accountId}/${t.id}`}
              sender={threadSender(t)}
              count={t.messageCount}
              subject={t.subject}
              snippet={t.snippet}
              time={rowTime(t.lastDate)}
              unread={t.unread}
              starred={starredView ? false : t.starred}
              selected={selected === i}
                    {...marked(i)}
              data-cursor={selected === i ? "" : undefined}
              onSelect={() => selected !== i && onSelect(i)}
              onOpen={() => onOpen(i)}
            />
          ))}
          {people.length === 0 && stacks.length === 0 && (
            <div className="px-3 py-10 text-center text-ui text-ink-faint">
              {starredView ? "Star a conversation with S to keep it here." : "Inbox zero. Nothing needs you."}
            </div>
          )}
        </div>
        {stacks.length > 0 && (
          <>
            <div className="flex items-center gap-3 pt-row pb-2">
              <div className="flex shrink-0 items-center gap-1 pr-3 pl-[30px] text-meta text-ink-faint">
                <span className="font-medium">Stacks</span>
                <span>
                  · {stacks.length} · {totalStack.toLocaleString("en")} {totalStack === 1 ? "message" : "messages"}
                </span>
              </div>
              <div className="h-px flex-1 bg-line" />
            </div>
            <div role="listbox" aria-label="Stacks" className="flex flex-col">
              {stacks.map((s, j) => {
                const i = people.length + j;
                return (
                  <StackRow
                    key={s.kind}
                    kind={s.kind}
                    senders={senderSummary(s.senders)}
                    count={s.threads.length}
                    selected={selected === i}
                    {...marked(i)}
                    data-cursor={selected === i ? "" : undefined}
                    onSelect={() => selected !== i && onSelect(i)}
                    onOpen={() => onOpen(i)}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
