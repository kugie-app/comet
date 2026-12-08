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

export type ConversationRowProps = {
  sender: string;
  count?: number;
  subject: string;
  snippet: string;
  time: string;
  unread?: boolean;
  selected?: boolean;
  starred?: boolean;
  onSelect?: () => void;
  onOpen?: () => void;
} & Omit<React.ComponentProps<"div">, "onSelect">;

// Paper: Component/ConversationRow · unread | read | selected
export function ConversationRow({
  sender,
  count,
  subject,
  snippet,
  time,
  unread,
  selected,
  starred,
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
        "flex h-row shrink-0 items-center gap-3 rounded-row px-3 text-ui tracking-ui",
        selected ? "bg-selected" : "hover:bg-hover",
        className,
      )}
      {...props}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", unread && "bg-accent")} />
      <span
        className={cn(
          "w-[150px] shrink-0 truncate",
          unread ? "font-medium text-ink" : "text-ink-2",
        )}
      >
        {sender}
        {count && count > 1 ? <span className="font-normal text-ink-faint"> {count}</span> : null}
      </span>
      <span className={cn("min-w-0 flex-1 truncate", unread ? "text-ink" : "text-ink-2")}>
        {starred && <Icon name="star" size={11} className="mr-1.5 -mt-0.5 inline text-star" />}
        {subject}
        {snippet && <span className="text-ink-faint"> — {snippet}</span>}
      </span>
      {selected ? (
        <span className="flex shrink-0 items-center gap-1">
          <Kbd>E</Kbd>
          <Kbd>S</Kbd>
        </span>
      ) : (
        <span className={cn("w-11 shrink-0 text-right text-meta", unread ? "text-ink-soft" : "text-ink-faint")}>
          {time}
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

// Paper: Component/StackRow · rest | selected. Icon hangs left so the name shares the sender lane.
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
        "flex h-row shrink-0 items-center gap-3 rounded-row pr-3 pl-1 text-ui tracking-ui",
        selected ? "bg-selected" : "hover:bg-hover",
        className,
      )}
      {...props}
    >
      <Icon name={meta.icon} className={selected ? "text-ink" : "text-ink-soft"} />
      <span className={cn("w-[150px] shrink-0 font-medium", selected ? "text-ink" : "text-ink-2")}>{meta.label}</span>
      <span className={cn("min-w-0 flex-1 truncate", selected ? "text-ink-soft" : "text-ink-faint")}>{senders}</span>
      {selected ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="text-meta text-ink-soft">Archive all</span>
          <Kbd>⇧E</Kbd>
        </span>
      ) : (
        <span className="w-11 shrink-0 text-right text-meta text-ink-soft">{count}</span>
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
