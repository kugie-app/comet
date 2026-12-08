import type * as React from "react";
import { Icon } from "../icons";
import { cn } from "../lib/cn";
import { Avatar } from "./avatar";

// Paper: Component/ComposerField — "To", "Subject" rows.
export function ComposerField({
  label,
  children,
  trailing,
  className,
}: {
  label: string;
  children: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-10 items-center gap-3 border-b border-line px-4", className)}>
      <span className="w-[52px] shrink-0 text-ui text-ink-faint">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{children}</div>
      {trailing}
    </div>
  );
}

// Paper: Component/RecipientToken
export function RecipientToken({
  name,
  initials,
  color,
  onRemove,
}: {
  name: string;
  initials: string;
  color?: string;
  onRemove?: () => void;
}) {
  return (
    <span className="group flex h-6 items-center gap-1.5 rounded-pill bg-white/[0.06] pr-2 pl-[3px]">
      <Avatar initials={initials} color={color} size={18} />
      <span className="text-ui tracking-ui text-ink">{name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className="hidden text-ink-faint group-hover:block hover:text-ink-2"
        >
          <Icon name="close" size={10} />
        </button>
      )}
    </span>
  );
}

// Paper: Component/SendButton — light pill with ⌘↵.
export function SendButton({ className, children = "Send", ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex items-center gap-2 rounded-pill bg-light-pill py-1.5 pr-1.5 pl-3.5 text-ui font-medium tracking-ui text-on-light outline-none hover:bg-white disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
      <span className="flex h-[18px] items-center justify-center rounded-key bg-on-light/[0.08] px-[5px] text-key leading-3 font-medium text-on-light/60">
        ⌘↵
      </span>
    </button>
  );
}

// Paper: Component/AiButton — "Write with AI ⌘J".
export function AiButton({ className, children = "Write with AI", ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex items-center gap-2 rounded-pill border border-line-strong px-3 py-1.5 text-ui tracking-ui outline-none hover:bg-hover disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <Icon name="sparkle" className="text-ink-soft" />
      <span className="font-medium text-ink-2">{children}</span>
      <span className="text-ink-faint">⌘J</span>
    </button>
  );
}
