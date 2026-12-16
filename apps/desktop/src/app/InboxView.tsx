import { ConversationRow, HANG, SectionLabel, StackRow } from "@comet/ui";
import { useEffect, useRef } from "react";
import { dayLabels } from "../lib/time";
import type { Account, Thread } from "../lib/types";
import { type AddressPrefs, addressTag, subjectWithoutTag } from "./addresses";
import type { Stack } from "./data";
import { senderSummary, threadSender } from "./data";

export type InboxItem = { type: "thread"; thread: Thread } | { type: "stack"; stack: Stack };

export function itemKey(i: InboxItem) {
  return i.type === "thread" ? `${i.thread.accountId}/${i.thread.id}` : `stack/${i.stack.kind}`;
}

// Paper 10: Inbox, centred. Conversations on top, stacks below, in the 680 column; dates and
// stack icons hang in the gutter to its left.
export function InboxView({
  people,
  stacks,
  accounts,
  selected,
  inRange = () => false,
  onSelect,
  onOpen,
  starredView,
  prefs = {},
  onlyAddress,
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
  prefs?: AddressPrefs;
  /** Set when the list shows only mail to one address (⇧A). */
  onlyAddress?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector("[data-cursor]")?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  // Rows in a Shift range share the selected look; the cursor row alone keeps its key hints.
  const marked = (i: number) =>
    inRange(i) && selected !== i ? { className: "bg-selected", "aria-selected": true as const } : {};
  const days = dayLabels(people.map((t) => t.lastDate));
  const syncing = accounts.some((a) => a.syncState === "initial");
  const failing = accounts.find((a) => a.syncState === "error");
  const totalStack = stacks.reduce((n, s) => n + s.threads.length, 0);

  return (
    <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto pt-12 pb-6">
      <div className="column flex flex-col">
        <SectionLabel
          label={starredView ? "Starred" : "Waiting on you"}
          count={people.length}
          note={[onlyAddress && `only mail to ${onlyAddress} · ⇧A for more`, syncing && "syncing…"].filter(Boolean).join(" · ") || undefined}
        />
        {failing && (
          <div className="mb-3 rounded-control border border-danger/25 bg-danger/[0.06] px-3 py-2 text-meta text-ink-2">
            <span className="font-medium text-danger">{failing.name}</span> isn't syncing: {failing.syncError}
          </div>
        )}
        <div role="listbox" aria-label="Conversations" aria-multiselectable className={`${HANG} flex flex-col pt-1`}>
          {people.map((t, i) => (
            <ConversationRow
              key={`${t.accountId}/${t.id}`}
              sender={threadSender(t)}
              count={t.messageCount}
              subject={subjectWithoutTag(t.subject, t.via, prefs)}
              tag={addressTag(t, prefs)}
              snippet={t.snippet}
              day={days[i]}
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
            <div className="py-10 pl-[78px] text-ui text-ink-faint">
              {starredView ? "Star a conversation with S to keep it here." : "Inbox zero. Nothing needs you."}
            </div>
          )}
        </div>
        {stacks.length > 0 && (
          <>
            <SectionLabel label="Stacks" count={totalStack} className="mt-10" />
            <div role="listbox" aria-label="Stacks" className={`${HANG} flex flex-col pt-1`}>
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
