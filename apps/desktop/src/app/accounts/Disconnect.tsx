import { Dialog, DialogContent, DialogDescription, DialogTitle, Icon, toast } from "@comet/ui";
import { useEffect, useRef, useState } from "react";
import { call } from "../../lib/ipc";
import type { Account, DisconnectPreview } from "../../lib/types";
import { now } from "../../lib/time";
import { whenLabel } from "../../lib/when";
import { formatBytes } from "./common";
import { TextButton } from "./Sheet";

/** "To Mira: Offsite dates" → "to Mira". */
function recipientOf(summary: string): string {
  const m = /^To ([^:]+):/.exec(summary);
  return m ? `to ${m[1]}` : summary;
}

/**
 * Paper: Component/ConfirmDialog · disconnect. Says plainly what happens before anything is
 * removed: Gmail keeps the mail, this Mac drops its cache, scheduled sends are cancelled.
 */
export function DisconnectDialog({
  account,
  onClose,
  onAddBack,
}: {
  account: Account | null;
  onClose: () => void;
  onAddBack: (email: string) => void;
}) {
  const [preview, setPreview] = useState<DisconnectPreview | null>(null);
  const [revoke, setRevoke] = useState(true);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setPreview(null);
    setRevoke(true);
    if (account) call("account_disconnect_preview", { id: account.id }).then(setPreview, () => {});
  }, [account]);

  if (!account) return null;
  const scheduled = preview?.scheduled ?? [];

  const go = async () => {
    setBusy(true);
    try {
      const done = await call("account_disconnect", { id: account.id, revoke });
      onClose();
      const note = revoke && !done.revoked ? " · Couldn't reach Google to revoke access" : "";
      toast(`${account.name} disconnected · ${formatBytes(done.bytes)} cleared${note}`, {
        action: { label: "Add it back", onClick: () => onAddBack(account.id) },
      });
    } catch (e) {
      toast(`Couldn't disconnect. ${(e as { message?: string }).message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="w-[460px] gap-0 overflow-hidden p-0"
        // The safe choice has focus, so Enter never disconnects by accident.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancelRef.current?.focus({ preventScroll: true });
        }}
      >
        <div className="flex flex-col gap-4 px-[22px] pt-[22px] pb-[18px]">
          <div className="flex flex-col gap-1.5">
            <DialogTitle className="text-title font-semibold tracking-title text-ink">Disconnect {account.name}?</DialogTitle>
            <DialogDescription className="text-ui text-ink-soft">
              Comet stops syncing {account.id} and clears it from this Mac. Nothing is deleted in Gmail.
            </DialogDescription>
          </div>
          <ul className="flex flex-col rounded-control border border-line bg-raised">
            <Line icon={<Icon name="check" strokeWidth={1.5} className="text-success" />} label="Your mail stays in Gmail">
              {preview ? `${preview.messages.toLocaleString("en")} messages` : ""}
            </Line>
            <Line icon={<Icon name="trash" strokeWidth={1.3} className="text-ink-soft" />} label="Cached mail removed from this Mac" last={scheduled.length === 0}>
              {preview ? formatBytes(preview.bytes) : ""}
            </Line>
            {scheduled.length > 0 && (
              <Line
                icon={<Icon name="warning" strokeWidth={1.3} className="text-star" />}
                label={`${scheduled.length} scheduled ${scheduled.length === 1 ? "send is" : "sends are"} cancelled`}
                last
              >
                {scheduled.length === 1 ? `${whenLabel(scheduled[0]!.sendAt, now())} ${recipientOf(scheduled[0]!.summary)}` : `next ${whenLabel(scheduled[0]!.sendAt, now())}`}
              </Line>
            )}
          </ul>
          <label className="flex cursor-default items-start gap-2.5">
            <input
              type="checkbox"
              checked={revoke}
              onChange={(e) => setRevoke(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-key border border-line-strong peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
            >
              {revoke && <Icon name="check" size={10} strokeWidth={1.6} className="text-white" />}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-ui text-ink-2">Also revoke Comet's access in Google</span>
              <span className="text-meta text-ink-faint">Signs Comet out of this account everywhere. Adding it back asks Google again.</span>
            </span>
          </label>
        </div>
        <div className="flex h-14 shrink-0 items-center gap-2 border-t border-line px-4">
          <span className="flex-1 text-meta text-ink-faint">You can add it back any time.</span>
          <TextButton ref={cancelRef} onClick={onClose}>
            Cancel
          </TextButton>
          <button
            type="button"
            disabled={busy}
            onClick={() => void go()}
            className="flex h-8 items-center rounded-pill border border-danger/25 bg-danger/10 px-3.5 text-ui leading-[14px] font-medium tracking-ui text-danger outline-none hover:bg-danger/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:opacity-50"
          >
            Disconnect
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Line({ icon, label, children, last }: { icon: React.ReactNode; label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <li className={`flex h-row items-center gap-2.5 px-3 ${last ? "" : "border-b border-line"}`}>
      {icon}
      <span className="flex-1 text-ui text-ink-2">{label}</span>
      <span className="text-meta text-ink-faint">{children}</span>
    </li>
  );
}
