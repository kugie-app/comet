import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Switch, toast } from "@comet/ui";
import { useEffect, useState } from "react";
import { CONSENT_KEY, sendTestReport } from "../lib/crash";
import { call, type CrashReports } from "../lib/ipc";

export const SENT = [
  "The error and where in Comet's code it happened",
  "Moments Comet stopped responding, and for how long",
  "Comet's version, macOS version and Mac model",
];
export const NEVER = ["Your mail, subjects, names or email addresses", "Links, your IP address or your Mac's name"];

export function useCrashReports() {
  const [status, setStatus] = useState<CrashReports | null>(null);
  useEffect(() => {
    call("crash_reports_status").then(setStatus, () => {});
  }, []);
  const answer = async (on: boolean) => {
    await call("setting_set", { key: CONSENT_KEY, value: on ? "on" : "off" });
    setStatus((s) => (s ? { ...s, consent: on ? "on" : "off" } : s));
    return status?.active !== on;
  };
  return { status, answer };
}

/** Takes effect at the next launch: offer the restart. */
function offerRestart(on: boolean) {
  toast(on ? "Crash reports start after a restart" : "Crash reports stop after a restart", {
    action: { label: "Restart", onClick: () => void call("app_restart") },
  });
}

/**
 * Asked once, after onboarding, of new and existing users alike. Nothing is sent until the user
 * says yes, and builds without a DSN never ask.
 */
export function CrashReportsQuestion() {
  const { status, answer } = useCrashReports();
  const open = !!status?.available && status.consent === null;
  const decide = async (on: boolean) => {
    try {
      // Saying yes starts reporting from the next launch; saying no changes nothing now.
      if ((await answer(on)) && on) offerRestart(true);
    } catch {
      toast("Couldn't save that. You can choose in Settings › About Comet.");
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && void decide(false)}>
      <DialogContent className="w-[460px] gap-4">
        <DialogTitle className="text-ui font-medium text-ink">Help fix Comet's bugs?</DialogTitle>
        <DialogDescription className="text-ui text-ink-soft">
          Comet can send a crash report when something breaks. It's off unless you turn it on, and you can change your mind in Settings › About Comet.
        </DialogDescription>
        <Lists />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => void decide(false)}>
            No thanks
          </Button>
          <Button size="sm" onClick={() => void decide(true)}>
            Send crash reports
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Lists() {
  return (
    <div className="grid grid-cols-2 gap-4 text-meta">
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-ink-2">Sent</span>
        {SENT.map((s) => (
          <span key={s} className="text-ink-soft">
            {s}
          </span>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-ink-2">Never sent</span>
        {NEVER.map((s) => (
          <span key={s} className="text-ink-soft">
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Settings › About Comet: the same choice, any time. Hidden in builds that can't report. */
export function CrashReportsRow() {
  const { status, answer } = useCrashReports();
  if (!status?.available) return null;
  const on = status.consent === "on";
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center justify-between gap-6">
        <div className="flex flex-col gap-0.5">
          <span>Send crash reports</span>
          <span className="text-meta text-ink-soft">Errors and freezes go to Comet's Sentry, scrubbed like the log. Applies after a restart.</span>
        </div>
        <Switch
          checked={on}
          aria-label="Send crash reports"
          onCheckedChange={(v) =>
            void answer(v).then(
              (changes) => changes && offerRestart(v),
              () => toast("Couldn't save that"),
            )
          }
        />
      </label>
      <Lists />
      {status.active && (
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void Promise.all([call("crash_test"), sendTestReport()]).then(
                ([core, ui]) => toast(core && ui ? "Test reports sent" : "Couldn't send a test report"),
                () => toast("Couldn't send a test report"),
              )
            }
          >
            Send a test report
          </Button>
        </div>
      )}
    </div>
  );
}
