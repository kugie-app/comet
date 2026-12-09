import type * as React from "react";
import { Icon } from "../icons";
import { cn } from "../lib/cn";
import { Kbd } from "./kbd";

// Paper: Component/ViewTab · active | rest
export function ViewTab({
  label,
  count,
  active,
  className,
  ...props
}: { label: string; count?: number; active?: boolean } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-pill px-2.5 py-[5px] text-ui tracking-ui outline-none",
        active ? "bg-white/[0.08]" : "hover:bg-hover",
        className,
      )}
      {...props}
    >
      <span className={cn("font-medium", active ? "text-ink" : "text-ink-soft")}>{label}</span>
      {count !== undefined && count > 0 && <span className="text-ink-soft">{count}</span>}
    </button>
  );
}

// Paper: Component/SearchTrigger — opens ⌘K.
export function SearchTrigger({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-7 w-[240px] shrink-0 items-center gap-2 rounded-control border border-line bg-white/[0.03] pr-1.5 pl-2.5 text-ui tracking-ui text-ink-faint outline-none hover:border-line-strong",
        className,
      )}
      {...props}
    >
      <Icon name="search" size={13} className="text-ink-faint" />
      <span className="flex-1 text-left">Search or run a command</span>
      <Kbd size="sm">⌘K</Kbd>
    </button>
  );
}

// Paper: Component/IconButton · rest | active | focused
export function IconButton({
  active,
  className,
  children,
  label,
  ...props
}: { active?: boolean; label: string } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-pill border border-line-strong text-ink-soft outline-none hover:text-ink-2",
        active && "bg-white/[0.06] text-ink",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

// Paper 10: Component/NavIcon · rest | active — Starred, Inbox, Search, centred in the title bar.
export function NavIcon({
  icon,
  label,
  active,
  className,
  ...props
}: { icon: "star" | "inbox" | "search"; label: string; active?: boolean } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "flex h-[30px] w-10 shrink-0 items-center justify-center rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        active ? "bg-white/[0.08] text-ink" : "text-ink-soft hover:bg-hover hover:text-ink-2",
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={15} />
    </button>
  );
}

// Paper 10: Component/SearchField · focused — the nav icons turn into this while searching.
export function SearchField({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <label
      className={cn(
        "flex h-8 w-[440px] max-w-[calc(100vw-280px)] shrink-0 items-center gap-2.5 rounded-control border border-line-strong bg-white/[0.06] pr-1.5 pl-3",
        className,
      )}
    >
      <Icon name="search" size={14} className="text-ink-soft" />
      <input
        type="text"
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-ui tracking-ui text-ink caret-accent outline-none placeholder:text-ink-faint"
        {...props}
      />
      <Kbd size="sm">Esc</Kbd>
    </label>
  );
}
