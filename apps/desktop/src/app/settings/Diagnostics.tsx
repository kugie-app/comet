import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, toast } from "@comet/ui";
import { useState } from "react";
import { call } from "../../lib/ipc";
import { openUrl } from "../../lib/open";

const NEW_ISSUE = "https://github.com/kugie-app/comet/issues/new";

/** A new bug report with the version filled in; the user pastes the diagnostics themselves. */
export function bugReportUrl(report: string): string {
  const version = report.match(/^Comet (\S+)/m)?.[1];
  const macos = report.match(/^macOS (.+)$/m)?.[1];
  const q = new URLSearchParams({ template: "bug_report.yml" });
  if (version) q.set("comet-version", version);
  if (macos) q.set("macos-version", macos);
  return `${NEW_ISSUE}?${q}`;
}

/**
 * Settings › About: the local log, shown in full before anything is shared. Nothing is sent
 * anywhere; the user copies it and decides where it goes.
 */
export function DiagnosticsRow() {
  const [report, setReport] = useState<string | null>(null);
  const show = () =>
    call("diag_report").then(setReport, () => toast("Couldn't read the diagnostics"));
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Diagnostics copied");
      return true;
    } catch {
      toast("Couldn't copy. Select the text and copy it by hand.");
      return false;
    }
  };

  return (
    <>
      <div className="flex items-center justify-between gap-6">
        <div className="flex flex-col gap-0.5">
          <span>Diagnostics</span>
          <span className="text-meta text-ink-soft">Errors and slow moments, logged on this Mac. No mail content, addresses or links.</span>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void show()}>
          View
        </Button>
      </div>
      <Dialog open={report !== null} onOpenChange={(o) => !o && setReport(null)}>
        <DialogContent className="w-[720px] gap-4">
          <DialogTitle className="text-ui font-medium text-ink">Diagnostics</DialogTitle>
          <DialogDescription className="text-meta text-ink-soft">
            This is everything a bug report would include. Read it first; nothing leaves your Mac unless you paste it somewhere.
          </DialogDescription>
          <pre className="max-h-[360px] overflow-auto rounded-control border border-line bg-raised p-3 font-mono text-[11px] leading-4 whitespace-pre-wrap text-ink-2 select-text">
            {report}
          </pre>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => report && void copy(report)}>
              Copy
            </Button>
            <Button
              size="sm"
              onClick={async () => {
                if (!report) return;
                await copy(report);
                await openUrl(bugReportUrl(report));
              }}
            >
              Copy and report a bug ↗
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
