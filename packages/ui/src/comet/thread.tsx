import type * as React from "react";
import { Icon } from "../icons";
import { cn } from "../lib/cn";
import { Avatar } from "./avatar";
import { Kbd } from "./kbd";

// Paper: Component/CollapsedMessage — earlier messages in a thread, 44px.
export function CollapsedMessage({
  from,
  initials,
  color,
  snippet,
  time,
  className,
  ...props
}: { from: string; initials: string; color?: string; snippet: string; time: string } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-11 w-full shrink-0 items-center gap-3 rounded-control border border-line bg-raised px-4 text-left outline-none hover:border-line-strong",
        className,
      )}
      {...props}
    >
      <Avatar initials={initials} color={color} size={24} />
      <span className="w-[120px] shrink-0 truncate text-ui font-medium tracking-ui text-ink-2">{from}</span>
      <span className="min-w-0 flex-1 truncate text-ui tracking-ui text-ink-faint">{snippet}</span>
      <span className="shrink-0 text-meta text-ink-faint">{time}</span>
    </button>
  );
}

// Paper: Component/MessageHeader
export function MessageHeader({
  name,
  address,
  to,
  time,
  initials,
  color,
}: {
  name: string;
  address: string;
  to: string;
  time: string;
  initials: string;
  color?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <Avatar initials={initials} color={color} size={32} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-baseline gap-2">
          <span className="text-ui font-medium tracking-ui text-ink">{name}</span>
          <span className="truncate text-meta text-ink-faint select-text">{address}</span>
        </div>
        <span className="truncate text-meta text-ink-faint">{to}</span>
      </div>
      <span className="shrink-0 text-meta text-ink-soft">{time}</span>
    </div>
  );
}

// Paper: Component/BlockedImagesNotice — dashed, sits above the body.
export function BlockedImagesNotice({
  count,
  onLoad,
  onAlways,
}: {
  count: number;
  onLoad: () => void;
  onAlways: () => void;
}) {
  return (
    <div className="flex h-row shrink-0 items-center gap-2.5 rounded-control border border-dashed border-line-strong bg-white/[0.02] pr-1.5 pl-3">
      <Icon name="imageBlocked" className="text-ink-soft" />
      <span className="flex-1 text-meta text-ink-soft">
        {count} remote {count === 1 ? "image" : "images"} blocked
      </span>
      <button
        type="button"
        onClick={onLoad}
        className="flex items-center gap-1.5 rounded-row px-2 py-[3px] text-meta font-medium text-ink hover:bg-hover"
      >
        Load images <span className="text-ink-faint">I</span>
      </button>
      <button
        type="button"
        onClick={onAlways}
        className="rounded-row px-2 py-[3px] text-meta font-medium text-ink-soft hover:bg-hover hover:text-ink-2"
      >
        Always for this sender
      </button>
    </div>
  );
}

const typeColors: Record<string, string> = {
  PDF: "text-danger bg-danger/[0.12]",
  ZIP: "text-ink-soft bg-white/[0.06]",
  IMG: "text-account-3 bg-account-3/[0.15]",
  DOC: "text-accent bg-accent/[0.15]",
};

// Paper: Component/Attachment
export function AttachmentChip({
  name,
  size,
  type,
  hint = "Quick Look ␣",
  onRemove,
  className,
  ...props
}: {
  name: string;
  size: string;
  type: string;
  hint?: string;
  onRemove?: () => void;
} & React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex h-12 w-[280px] shrink-0 items-center gap-2.5 rounded-control border border-line bg-raised px-3",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "flex h-8 w-7 shrink-0 items-center justify-center rounded-key font-mono text-[9px] leading-[10px] font-medium",
          typeColors[type] ?? typeColors.ZIP,
        )}
      >
        {type}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-ui font-medium tracking-ui text-ink-2">{name}</span>
        <span className="text-meta text-ink-faint">
          {size}
          {hint ? ` · ${hint}` : ""}
        </span>
      </span>
      {onRemove && (
        <button type="button" aria-label={`Remove ${name}`} onClick={onRemove} className="text-ink-faint hover:text-ink-2">
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  );
}

// Paper: Component/ReplyBar — collapsed reply at the end of a thread.
export function ReplyBar({
  to,
  fromAccount,
  className,
  ...props
}: { to: string; fromAccount: string } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-11 w-full shrink-0 items-center gap-2.5 rounded-panel border border-line-strong bg-raised pr-2 pl-3.5 text-left outline-none hover:border-white/20",
        className,
      )}
      {...props}
    >
      <span className="flex-1 text-ui tracking-ui text-ink-faint">Reply to {to}…</span>
      <span className="text-meta text-ink-faint">
        from <span className="font-medium text-ink-soft">{fromAccount}</span>
      </span>
      <span className="flex items-center gap-1">
        <Kbd>R</Kbd>
        <Kbd>⇧R all</Kbd>
      </span>
    </button>
  );
}
