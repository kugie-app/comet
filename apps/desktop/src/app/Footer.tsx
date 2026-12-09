import { Icon, Kbd, Tooltip, TooltipContent, TooltipTrigger, cn } from "@comet/ui";
import { useEffect, useState } from "react";
import { call } from "../lib/ipc";
import { ago } from "../lib/time";
import type { SyncProgress } from "../lib/types";

export type Hint = { keys: string[]; label: string };

/** Every screen ends its hints with the command menu, so people know it is there. */
const COMMANDS: Hint = { keys: ["⌘K"], label: "all commands" };

/**
 * Paper 10: Footer. Key hints on the left; on the right only the cache size and a sync button.
 * The button spins while syncing, syncs when pressed and tells the last sync time on hover.
 */
export function Footer({
  hints,
  cached,
  progress,
  syncedAt,
}: {
  hints: Hint[];
  cached: number | null;
  progress: SyncProgress | null;
  /** When the last sync finished, across accounts. */
  syncedAt: number | null;
}) {
  return (
    <footer className="flex h-row shrink-0 items-center gap-5 border-t border-line pr-3 pl-5">
      {[...hints, COMMANDS].map((h) => (
        <span key={h.label} className="flex items-center gap-1.5">
          {h.keys.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
          <span className="text-meta text-ink-faint">{h.label}</span>
        </span>
      ))}
      <span className="flex-1" />
      <span className="flex items-center gap-2">
        {cached !== null && (
          <span className="text-meta text-ink-faint">{cached.toLocaleString("en")} messages cached</span>
        )}
        <SyncButton progress={progress} syncedAt={syncedAt} />
      </span>
    </footer>
  );
}

export function SyncButton({ progress, syncedAt }: { progress: SyncProgress | null; syncedAt: number | null }) {
  const online = useOnline();
  // Spins from the click until sync_now returns, and whenever a sync reports progress.
  const [pressed, setPressed] = useState(false);
  const syncing = pressed || progress !== null;
  const sync = () => {
    if (syncing || !online) return;
    setPressed(true);
    call("sync_now", { wait: true }).then(
      () => setPressed(false),
      () => setPressed(false),
    );
  };
  const [title, detail] = !online
    ? ["Offline", "Changes sync when you're back"]
    : progress
      ? [`Syncing ${progress.accountId}`, `${progress.done.toLocaleString("en")} of ${progress.total.toLocaleString("en")}`]
      : syncing
        ? ["Syncing…", "Checking every account"]
        : [`Synced ${ago(syncedAt)}`, "Click to sync now"];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={syncing ? "Syncing" : "Sync now"}
          aria-busy={syncing || undefined}
          onClick={sync}
          className={cn(
            "flex size-6 items-center justify-center rounded-row outline-none hover:bg-white/[0.06] focus-visible:bg-white/[0.06]",
            syncing ? "text-accent" : online ? "text-ink-faint hover:text-ink-2" : "text-ink-faint/50",
          )}
        >
          <Icon name="sync" size={13} strokeWidth={1.3} className={syncing ? "animate-spin" : undefined} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" align="end" className="flex-col items-start gap-0.5 px-2.5 py-1.5">
        <span className="font-medium text-ink">{title}</span>
        <span className="text-ink-faint">{detail}</span>
      </TooltipContent>
    </Tooltip>
  );
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  return online;
}
