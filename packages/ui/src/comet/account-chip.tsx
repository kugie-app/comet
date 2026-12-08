import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { Icon } from "../icons";
import { cn } from "../lib/cn";
import { Avatar } from "./avatar";
import { Kbd } from "./kbd";

export type ChipAccount = {
  id: string;
  /** Short label the user chose, e.g. "Work". */
  name: string;
  /** Domain shown after the name, e.g. "kugie.app". */
  domain: string;
  color: string;
};

type Props = {
  accounts: ChipAccount[];
  /** The account of the selected row, which the chip follows. Null shows "N accounts". */
  current: ChipAccount | null;
  /** When set, the inbox is filtered to this account ("Personal only"). */
  pinned?: ChipAccount | null;
} & React.ComponentProps<"button">;

// Paper: Component/AccountChip · all | single | pinned | changing
// Fixed 184px so the view tabs never move. When the followed account changes, the old label
// rolls up and fades while the new one rises in (180ms).
export function AccountChip({ accounts, current, pinned, className, ...props }: Props) {
  const shown = pinned ?? current;
  const [previous, setPrevious] = useState<ChipAccount | null>(null);
  const last = useRef<ChipAccount | null>(shown);

  useEffect(() => {
    if (last.current?.id === shown?.id) return;
    setPrevious(last.current);
    last.current = shown;
    const t = setTimeout(() => setPrevious(null), 200);
    return () => clearTimeout(t);
  }, [shown]);

  return (
    <button
      type="button"
      aria-label={pinned ? `${pinned.name} only` : shown ? `Account: ${shown.name}` : `${accounts.length} accounts`}
      className={cn(
        "flex h-7 w-[184px] shrink-0 items-center gap-1.5 rounded-pill border pr-2.5 pl-[3px] outline-none",
        pinned ? "border-white/20 bg-white/[0.06]" : "border-line bg-white/[0.03] hover:border-line-strong",
        className,
      )}
      {...props}
    >
      {shown ? (
        <Avatar initials={shown.name.slice(0, 1).toUpperCase()} color={shown.color} size={22} />
      ) : (
        <span className="flex items-center">
          {accounts.slice(0, 3).map((a, i) => (
            <Avatar
              key={a.id}
              initials={a.name.slice(0, 1).toUpperCase()}
              color={a.color}
              size={22}
              ring
              className={i > 0 ? "-ml-2" : undefined}
            />
          ))}
        </span>
      )}
      <span className="relative h-5 min-w-0 flex-1 overflow-hidden text-left">
        {previous && !pinned && (
          <span key={`out-${previous.id}`} className="absolute inset-0 flex items-baseline gap-2 animate-chip-out">
            <Label account={previous} />
          </span>
        )}
        <span key={`in-${shown?.id ?? "all"}`} className={cn("absolute inset-0 flex items-baseline gap-2", previous && "animate-chip-in")}>
          {pinned ? (
            <span className="truncate text-ui font-medium tracking-ui text-ink">{pinned.name} only</span>
          ) : shown ? (
            <Label account={shown} />
          ) : (
            <span className="truncate text-ui font-medium tracking-ui text-ink">{accounts.length} accounts</span>
          )}
        </span>
      </span>
      {pinned ? <Kbd size="sm">⌃0</Kbd> : <Icon name="chevronDown" size={10} className="text-ink-faint" />}
    </button>
  );
}

function Label({ account }: { account: ChipAccount }) {
  return (
    <>
      <span className="shrink-0 text-ui font-medium tracking-ui text-ink">{account.name}</span>
      <span className="min-w-0 truncate text-meta text-ink-faint">{account.domain}</span>
    </>
  );
}
