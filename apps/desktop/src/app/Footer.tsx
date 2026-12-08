import { Kbd } from "@comet/ui";
import { useEffect, useState } from "react";
import type { SyncProgress } from "../lib/types";

export type Hint = { keys: string[]; label: string };

// Paper: Footer — key hints on the left, cache status on the right.
export function Footer({ hints, cached, progress }: { hints: Hint[]; cached: number | null; progress: SyncProgress | null }) {
  const online = useOnline();
  return (
    <footer className="flex h-row shrink-0 items-center gap-5 border-t border-line bg-sidebar px-5">
      {hints.map((h) => (
        <span key={h.label} className="flex items-center gap-1.5">
          {h.keys.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
          <span className="text-meta text-ink-faint">{h.label}</span>
        </span>
      ))}
      <span className="flex-1" />
      <span className="flex items-center gap-1.5 text-meta text-ink-faint">
        {progress ? (
          <>
            <span className="size-1.5 animate-pulse rounded-full bg-accent" />
            Syncing {progress.accountId} · {progress.done.toLocaleString("en")} of {progress.total.toLocaleString("en")}
          </>
        ) : online ? (
          <>
            <span className="size-1.5 rounded-full bg-success" />
            Offline ready{cached !== null ? ` · ${cached.toLocaleString("en")} messages cached` : ""}
          </>
        ) : (
          <>
            <span className="size-1.5 rounded-full bg-ink-faint" />
            Offline · changes sync when you're back
          </>
        )}
      </span>
    </footer>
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
