import { Dialog, DialogContent, DialogTitle, Kbd, cn } from "@comet/ui";
import { useEffect, useMemo, useState } from "react";
import { now } from "../lib/time";
import { presets, toLocalInput, whenLabel } from "../lib/when";

/** Pick a time for Send later or Remind me: presets on 1–4, or a date and time. */
export function WhenPicker({
  open,
  title,
  note,
  onPick,
  onCancel,
}: {
  open: boolean;
  title: string;
  note: string;
  onPick: (at: number) => void;
  onCancel: () => void;
}) {
  const options = useMemo(() => presets(now()), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [active, setActive] = useState(0);
  const [custom, setCustom] = useState(() => toLocalInput(now() + 3_600_000));
  useEffect(() => setActive(0), [open]);
  const customAt = new Date(custom).getTime();
  const customOk = Number.isFinite(customAt) && customAt > now();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent
        className="w-[360px] gap-2 p-1.5"
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).tagName === "INPUT") return;
          const n = Number(e.key);
          if (n >= 1 && n <= options.length) {
            e.preventDefault();
            onPick(options[n - 1]!.at);
          } else if (e.key === "ArrowDown" || e.key === "j") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === "ArrowUp" || e.key === "k") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            onPick(options[active]!.at);
          }
        }}
      >
        <DialogTitle className="px-2.5 pt-1.5 text-meta font-medium text-ink-soft">{title}</DialogTitle>
        <div role="listbox" aria-label={title} className="flex flex-col">
          {options.map((o, i) => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setActive(i)}
              onClick={() => onPick(o.at)}
              className={cn(
                "flex h-8 items-center gap-2.5 rounded-row px-2.5 text-left text-ui outline-none",
                i === active ? "bg-selected text-ink" : "text-ink-2",
              )}
            >
              <span className="flex-1">{o.label}</span>
              <span className="text-meta text-ink-faint">{whenLabel(o.at, now())}</span>
              <Kbd>{i + 1}</Kbd>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-line px-2.5 pt-2.5 pb-1">
          <input
            type="datetime-local"
            aria-label="Pick a date and time"
            value={custom}
            min={toLocalInput(now())}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && customOk) onPick(customAt);
            }}
            className="h-7 flex-1 rounded-control border border-line bg-white/[0.03] px-2 text-ui text-ink outline-none [color-scheme:dark] focus:border-line-strong"
          />
          <button
            type="button"
            disabled={!customOk}
            onClick={() => onPick(customAt)}
            className="h-7 rounded-pill border border-line-strong px-3 text-ui font-medium text-ink-2 hover:bg-hover disabled:opacity-40"
          >
            Set
          </button>
        </div>
        <p className="px-2.5 pb-1.5 text-meta text-ink-faint">{note}</p>
      </DialogContent>
    </Dialog>
  );
}
