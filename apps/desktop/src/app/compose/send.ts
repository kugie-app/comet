import { toast } from "@comet/ui";
import { call } from "../../lib/ipc";
import { now } from "../../lib/time";
import type { Draft } from "../../lib/types";
import { errorMessage } from "../../lib/types";
import { whenLabel } from "../../lib/when";
import { offerUndo } from "../actions";

/**
 * Queues a draft. Send goes after a ten-second undo window; Send later at `sendAt`. Either way,
 * Undo (Z) takes it back and reopens it.
 */
export async function sendDraft(draft: Draft, reopen: (d: Draft) => void, sendAt?: number): Promise<boolean> {
  let id: string;
  try {
    id = (await call("send_queue", { draft, sendAt: sendAt ?? null })).id;
  } catch (e) {
    toast(errorMessage(e));
    return false;
  }
  const message = sendAt ? `Scheduled for ${whenLabel(sendAt, now())}` : "Sending…";
  offerUndo(
    message,
    async () => {
      const back = await call("send_cancel", { id });
      if (back) reopen(back);
      else toast("Too late to undo: it has been sent.");
    },
    sendAt ? undefined : 10_000,
  );
  return true;
}
