import type * as React from "react";
import { Icon, type IconName } from "../icons";
import { cn } from "../lib/cn";
import { Avatar } from "./avatar";
import { Kbd } from "./kbd";

// Paper: Component/RowList — the panel rows sit in (12 radius, 6/8 inset).
export function RowList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="listbox"
      className={cn("flex flex-col rounded-panel border border-line bg-panel px-2 py-1.5", className)}
      {...props}
    />
  );
}

// Paper: Component/GroupLabel — "Stacks · 3", hanging so text aligns with the sender lane.
export function GroupLabel({ label, count, className }: { label: string; count?: number; className?: string }) {
  return (
    <div className={cn("flex items-center gap-1 px-3 pt-5 pb-2 text-meta text-ink-faint", className)}>
      <span className="font-medium">{label}</span>
      {count !== undefined && <span>· {count}</span>}
    </div>
  );
}

// Paper 10: Component/SectionLabel — "WAITING ON YOU 4", small caps on the column edge.
export function SectionLabel({
  label,
  count,
  note,
  className,
}: {
  label: string;
  count?: number;
  /** Quieter text after the count, e.g. "searching Gmail…". */
  note?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex h-8 items-center gap-2 text-key leading-3 font-medium text-ink-faint", className)}>
      <span className="tracking-[0.08em] uppercase">{label}</span>
      {count !== undefined && <span>{count.toLocaleString("en")}</span>}
      {note && <span className="font-normal">· {note}</span>}
    </div>
  );
}

/**
 * Rows hang into a 64px gutter left of the column (dates, stack icons) plus a 14px dot lane, so
 * names line up with the column edge. Wrap a list of rows in `hang` to pull them out to it.
 */
export const HANG = "-ml-[78px]";

export type ConversationRowProps = {
  sender: string;
  count?: number;
  subject: string;
  snippet: string;
  /** Shown in the gutter: the day, on the first row of each day. */
  day?: string;
  unread?: boolean;
  selected?: boolean;
  starred?: boolean;
  /** A chip before the subject: the address the mail came in on ("Company"). */
  tag?: { label: string; color?: string };
  onSelect?: () => void;
  onOpen?: () => void;
} & Omit<React.ComponentProps<"div">, "onSelect">;

/** The address a mail came in on, as a small chip: "Company". */
export function AddressTag({ label, color }: { label: string; color?: string }) {
  return (
    <span
      title={`Sent to ${label}`}
      className="mr-1.5 inline-flex h-[18px] items-center gap-1 rounded-key bg-white/[0.06] px-1.5 align-[1px] text-key leading-3 font-medium text-ink-soft"
    >
      {color && <span aria-hidden className="size-1.5 rounded-full" style={{ background: color }} />}
      {label}
    </span>
  );
}

// Paper 10: Component/ConversationRow · unread | read | selected
export function ConversationRow({
  sender,
  count,
  subject,
  snippet,
  day,
  unread,
  selected,
  starred,
  tag,
  onSelect,
  onOpen,
  className,
  ...props
}: ConversationRowProps) {
  return (
    <div
      role="option"
      aria-selected={selected}
      data-unread={unread || undefined}
      onMouseMove={onSelect}
      onClick={onOpen}
      className={cn(
        "flex h-row shrink-0 items-center rounded-row pr-3 text-ui tracking-ui",
        selected ? "bg-selected" : "hover:bg-hover",
        className,
      )}
      {...props}
    >
      <span className="w-16 shrink-0 truncate pr-3.5 text-right text-meta text-ink-faint">{day}</span>
      <span className="flex w-3.5 shrink-0 items-center">
        <span className={cn("size-1.5 rounded-full", unread && "bg-accent")} />
      </span>
      <span className={cn("w-[168px] shrink-0 truncate pr-4 font-medium", unread || selected ? "text-ink" : "text-ink-2")}>
        {sender}
        {count && count > 1 ? <span className="font-normal text-ink-faint"> {count}</span> : null}
      </span>
      <span className={cn("min-w-0 flex-1 truncate", unread || selected ? "text-ink" : "text-ink-2")}>
        {starred && <Icon name="star" size={11} aria-label="Starred" className="mr-1.5 -mt-0.5 inline text-star" />}
        {tag && <AddressTag {...tag} />}
        {subject}
        {snippet && <span className="ml-2 text-ink-faint">{snippet}</span>}
      </span>
      {selected && (
        <span className="flex shrink-0 items-center gap-1.5 pl-3">
          <span className="text-meta text-ink-soft">Archive</span>
          <Kbd>E</Kbd>
        </span>
      )}
    </div>
  );
}

export type StackKind = "newsletters" | "notifications" | "receipts" | "social" | "updates";

export const stackMeta: Record<StackKind, { label: string; icon: IconName }> = {
  newsletters: { label: "Newsletters", icon: "newsletters" },
  notifications: { label: "Notifications", icon: "notifications" },
  receipts: { label: "Receipts", icon: "receipts" },
  social: { label: "Social", icon: "social" },
  updates: { label: "Updates", icon: "updates" },
};

// Paper 10: Component/StackRow · rest | selected. The icon sits in the gutter; the name shares
// the sender lane.
export function StackRow({
  kind,
  senders,
  count,
  selected,
  onSelect,
  onOpen,
  className,
  ...props
}: {
  kind: StackKind;
  senders: string;
  count: number;
  selected?: boolean;
  onSelect?: () => void;
  onOpen?: () => void;
} & Omit<React.ComponentProps<"div">, "onSelect">) {
  const meta = stackMeta[kind];
  return (
    <div
      role="option"
      aria-selected={selected}
      onMouseMove={onSelect}
      onClick={onOpen}
      className={cn(
        "flex h-row shrink-0 items-center rounded-row pr-3 text-ui tracking-ui",
        selected ? "bg-selected" : "hover:bg-hover",
        className,
      )}
      {...props}
    >
      <span className="flex w-16 shrink-0 justify-end pr-3.5">
        <Icon name={meta.icon} className={selected ? "text-ink-soft" : "text-ink-faint"} />
      </span>
      <span className="w-3.5 shrink-0" />
      <span className={cn("shrink-0 font-medium", selected ? "text-ink" : "text-ink-2")}>{meta.label}</span>
      <span className="shrink-0 pr-2.5 pl-2 text-ink-faint">{count.toLocaleString("en")}</span>
      <span className={cn("min-w-0 flex-1 truncate", selected ? "text-ink-2" : "text-ink-soft")}>{senders}</span>
      {selected && (
        <span className="flex shrink-0 items-center gap-1.5 pl-3">
          <span className="text-meta text-ink-soft">Archive all</span>
          <Kbd>⇧E</Kbd>
        </span>
      )}
    </div>
  );
}

// Paper: Component/SenderGroup — inside an open stack; holds the bulk actions. Groups after the
// first get a hairline and 8px of air above.
export function SenderGroupHeader({
  name,
  address,
  count,
  mark,
  markColor = "#24292f",
  actions = [],
  divided,
}: {
  name: string;
  address: string;
  count: number;
  mark: string;
  markColor?: string;
  actions?: { label: string; onClick: () => void }[];
  divided?: boolean;
}) {
  return (
    <div className={cn("flex h-10 shrink-0 items-center gap-3 pr-3", divided && "mt-2 border-t border-line")}>
      <Avatar initials={mark} color={markColor} size={14} />
      <span className="text-ui font-medium tracking-ui text-ink">{name}</span>
      <span className="min-w-0 truncate text-meta text-ink-faint">
        {count} · {address}
      </span>
      <span className="flex-1" />
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          onClick={a.onClick}
          className="shrink-0 text-meta font-medium text-ink-soft outline-none hover:text-ink-2"
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

// Paper: "15 more from GitHub" — expands a sender group.
export function MoreRow({
  label,
  selected,
  onSelect,
  onOpen,
}: {
  label: string;
  selected?: boolean;
  onSelect?: () => void;
  onOpen?: () => void;
}) {
  return (
    <div
      role="option"
      aria-selected={selected}
      onMouseMove={onSelect}
      onClick={onOpen}
      className={cn(
        "flex h-7 shrink-0 items-center rounded-row pr-3 pl-[30px] text-meta",
        selected ? "bg-selected text-ink-soft" : "text-ink-faint hover:bg-hover",
      )}
    >
      {label}
    </div>
  );
}

// Paper: Component/StackMailRow · unread | read — a 32px row under a sender group.
export function StackMailRow({
  subject,
  snippet,
  time,
  unread,
  starred,
  selected,
  onSelect,
  onOpen,
  className,
  ...props
}: {
  subject: string;
  snippet?: string;
  time: string;
  unread?: boolean;
  starred?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onOpen?: () => void;
} & Omit<React.ComponentProps<"div">, "onSelect">) {
  return (
    <div
      role="option"
      aria-selected={selected}
      onMouseMove={onSelect}
      onClick={onOpen}
      className={cn(
        "flex h-8 shrink-0 items-center gap-3 rounded-row px-3 text-ui tracking-ui",
        selected ? "bg-selected" : "hover:bg-hover",
        className,
      )}
      {...props}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", unread && "bg-accent")} />
      <span className={cn("min-w-0 flex-1 truncate", unread ? "text-ink-2" : "text-ink-soft")}>
        {starred && <Icon name="star" size={11} aria-label="Starred" className="mr-1.5 -mt-0.5 inline text-star" />}
        {subject}
        {snippet && <span className="text-ink-faint"> — {snippet}</span>}
      </span>
      <span className="w-11 shrink-0 text-right text-meta text-ink-faint">{time}</span>
    </div>
  );
}
