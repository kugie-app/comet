import { Kbd, MoreRow, SenderGroupHeader, StackMailRow, colorFor, initialsOf, stackMeta } from "@comet/ui";
import type { StackKind } from "@comet/ui";
import { useEffect, useMemo, useRef } from "react";
import { rowTime } from "../lib/time";
import type { Thread } from "../lib/types";

export type SenderGroup = { email: string; name: string; threads: Thread[] };

export type StackEntry =
  | { type: "thread"; thread: Thread; group: SenderGroup }
  | { type: "more"; group: SenderGroup; hidden: number };

export const GROUP_PREVIEW = 3;

/** Groups a stack's threads by sender, newest sender first. */
export function groupBySender(threads: Thread[]): SenderGroup[] {
  const map = new Map<string, SenderGroup>();
  for (const t of [...threads].sort((a, b) => b.lastDate - a.lastDate)) {
    const key = t.lastFromEmail.toLowerCase();
    let g = map.get(key);
    if (!g) {
      g = { email: key, name: t.lastFromName || key, threads: [] };
      map.set(key, g);
    }
    g.threads.push(t);
  }
  return [...map.values()];
}

/** The selectable rows of an open stack: up to three items per sender, then "N more". */
export function stackEntries(groups: SenderGroup[], expanded: Set<string>): StackEntry[] {
  const out: StackEntry[] = [];
  for (const g of groups) {
    const open = expanded.has(g.email);
    const shown = open ? g.threads : g.threads.slice(0, GROUP_PREVIEW);
    for (const t of shown) out.push({ type: "thread", thread: t, group: g });
    if (!open && g.threads.length > GROUP_PREVIEW) out.push({ type: "more", group: g, hidden: g.threads.length - GROUP_PREVIEW });
  }
  return out;
}

export function entryKey(e: StackEntry) {
  return e.type === "thread" ? `${e.thread.accountId}/${e.thread.id}` : `more/${e.group.email}`;
}

// Paper: 02 Open stack (aC5). Mail grouped by sender; the group header holds bulk actions.
export function StackView({
  kind,
  groups,
  entries,
  selected,
  inRange = () => false,
  onSelect,
  onOpen,
  onBack,
  onArchiveAll,
  onArchiveSender,
  onUnsubscribe,
  onMute,
}: {
  kind: StackKind;
  groups: SenderGroup[];
  entries: StackEntry[];
  selected: number;
  /** Rows in a Shift-selected range. */
  inRange?: (i: number) => boolean;
  onSelect: (i: number) => void;
  onOpen: (i: number) => void;
  onBack: () => void;
  onArchiveAll: () => void;
  onArchiveSender: (g: SenderGroup) => void;
  onUnsubscribe: (g: SenderGroup) => void;
  onMute: (g: SenderGroup) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector("[data-cursor]")?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const total = groups.reduce((n, g) => n + g.threads.length, 0);
  const accounts = useMemo(() => new Set(groups.flatMap((g) => g.threads.map((t) => t.accountId))).size, [groups]);
  const index = new Map(entries.map((e, i) => [entryKey(e), i]));

  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto pt-7 pb-6">
      <div className="column flex flex-col">
        <div className="flex flex-col gap-1.5 pb-5">
          <div className="flex items-center gap-2 text-meta">
            <button type="button" onClick={onBack} className="flex items-center gap-2 outline-none">
              <Kbd>Esc</Kbd>
              <span className="text-ink-faint hover:text-ink-soft">Inbox</span>
            </button>
            <span className="text-ink-faint">/</span>
            <span className="text-ink-soft">Stacks</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex flex-1 items-baseline gap-3">
              <h1 className="text-title font-medium text-ink">{stackMeta[kind].label}</h1>
              <span className="text-meta text-ink-faint">
                {total} {total === 1 ? "message" : "messages"} from {groups.length} {groups.length === 1 ? "sender" : "senders"}
                {accounts > 1 ? ` · ${accounts} accounts` : ""}
              </span>
            </div>
            {total > 0 && (
              <button
                type="button"
                onClick={onArchiveAll}
                className="flex items-center gap-2 rounded-pill bg-light-pill py-[5px] pr-1.5 pl-3 text-ui font-medium tracking-ui text-on-light outline-none hover:bg-white"
              >
                Archive all {total}
                <span className="flex h-[18px] items-center rounded-key bg-on-light/[0.08] px-[5px] text-key leading-3 font-medium text-on-light/60">
                  ⇧E
                </span>
              </button>
            )}
          </div>
        </div>
        <div role="listbox" aria-label={stackMeta[kind].label} className="flex flex-col">
          {groups.map((g, gi) => {
            const unsubscribable = g.threads.some((t) => t.unsubscribeId);
            const shown = entries.filter((e) => e.group === g);
            return (
              <div key={g.email} className="flex flex-col">
                <SenderGroupHeader
                  name={g.name}
                  address={g.email}
                  count={g.threads.length}
                  mark={initialsOf(g.name).slice(0, 1)}
                  markColor={colorFor(g.email)}
                  divided={gi > 0}
                  actions={[
                    { label: `Archive ${g.threads.length}`, onClick: () => onArchiveSender(g) },
                    unsubscribable
                      ? { label: "Unsubscribe", onClick: () => onUnsubscribe(g) }
                      : { label: "Mute sender", onClick: () => onMute(g) },
                  ]}
                />
                {shown.map((e) => {
                  const i = index.get(entryKey(e))!;
                  return e.type === "thread" ? (
                    <StackMailRow
                      key={entryKey(e)}
                      subject={e.thread.subject}
                      snippet={e.thread.snippet}
                      time={rowTime(e.thread.lastDate)}
                      unread={e.thread.unread}
                      starred={e.thread.starred}
                      selected={selected === i}
                      data-cursor={selected === i ? "" : undefined}
                      {...(inRange(i) && selected !== i ? { className: "bg-selected", "aria-selected": true as const } : {})}
                      onSelect={() => selected !== i && onSelect(i)}
                      onOpen={() => onOpen(i)}
                    />
                  ) : (
                    <MoreRow
                      key={entryKey(e)}
                      label={`${e.hidden} more from ${g.name}`}
                      selected={selected === i}
                      data-cursor={selected === i ? "" : undefined}
                      onSelect={() => selected !== i && onSelect(i)}
                      onOpen={() => onOpen(i)}
                    />
                  );
                })}
              </div>
            );
          })}
          {total === 0 && <div className="px-3 py-10 text-center text-ui text-ink-faint">This stack is clear.</div>}
        </div>
      </div>
    </div>
  );
}

