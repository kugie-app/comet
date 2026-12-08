import { Dialog, DialogContent, DialogDescription, DialogTitle, Icon, Kbd } from "@comet/ui";
import { useState } from "react";
import { call } from "../lib/ipc";

export type LocalFeature = "sendLater" | "remind";

const copy: Record<LocalFeature, { title: string; body: string; gmail: string; alt: string; go: string }> = {
  sendLater: {
    title: "Send later runs on this Mac",
    body: "Comet is local-first: a scheduled message waits here, on your Mac, and goes out while Comet is open. If your Mac is asleep or Comet is closed at that time, it goes out the next time you open Comet.",
    gmail:
      "If it has to leave on the minute, schedule it in Gmail instead. Save it as a Gmail draft here, then use Schedule send in Gmail on any device.",
    alt: "Save as Gmail draft",
    go: "Schedule here",
  },
  remind: {
    title: "Remind me runs on this Mac",
    body: "Comet is local-first: the reminder is kept here, on your Mac. The conversation leaves your inbox now and comes back at that time while Comet is open, or the next time you open it.",
    gmail:
      "Your phone and Gmail on the web won't know about it. If you want it everywhere, use Snooze in the Gmail app instead.",
    alt: "Keep it in the inbox",
    go: "Remind me here",
  },
};

const settingKey = (f: LocalFeature) => `notice.${f}`;

/** True once the user ticked "Don't show this again" for a feature. */
export async function noticeDismissed(f: LocalFeature): Promise<boolean> {
  try {
    return (await call("setting_get", { key: settingKey(f) })) === "dismissed";
  } catch {
    return false;
  }
}

/**
 * The first-time explanation for features that only work while this Mac runs Comet. It points
 * people to Gmail's own scheduling when that is the better tool.
 */
export function LocalFirstNotice({
  feature,
  open,
  onAlternative,
  onContinue,
  onCancel,
}: {
  feature: LocalFeature;
  open: boolean;
  onAlternative: () => void;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const [dontShow, setDontShow] = useState(false);
  const c = copy[feature];
  const remember = () => {
    if (dontShow) void call("setting_set", { key: settingKey(feature), value: "dismissed" });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="w-[460px] gap-3">
        <div className="flex items-center gap-2">
          <Icon name="clock" className="text-ink-soft" />
          <DialogTitle className="text-ui font-medium tracking-ui text-ink">{c.title}</DialogTitle>
        </div>
        <DialogDescription className="text-ui leading-5 text-ink-2">{c.body}</DialogDescription>
        <p className="text-ui leading-5 text-ink-soft">{c.gmail}</p>
        <label className="mt-1 flex items-center gap-2 text-meta text-ink-soft select-none">
          <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} className="accent-accent" />
          Don't show this again
        </label>
        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              remember();
              onAlternative();
            }}
            className="rounded-pill border border-line-strong px-3 py-1.5 text-ui font-medium tracking-ui text-ink-2 hover:bg-hover"
          >
            {c.alt}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              remember();
              onContinue();
            }}
            className="flex items-center gap-2 rounded-pill bg-light-pill py-1.5 pr-1.5 pl-3.5 text-ui font-medium tracking-ui text-on-light hover:bg-white"
          >
            {c.go}
            <Kbd className="border-0 bg-on-light/[0.08] text-on-light/60">↵</Kbd>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The one line left once the notice is dismissed. */
export function localFirstReminder(f: LocalFeature) {
  return f === "sendLater" ? "Sends from this Mac while Comet is open." : "Comes back on this Mac while Comet is open.";
}
