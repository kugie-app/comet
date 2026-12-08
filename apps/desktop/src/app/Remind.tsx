import { toast } from "@comet/ui";
import { useCallback, useState } from "react";
import { call } from "../lib/ipc";
import { now } from "../lib/time";
import type { ThreadRef } from "../lib/types";
import { errorMessage } from "../lib/types";
import { whenLabel } from "../lib/when";
import { offerUndo } from "./actions";
import { LocalFirstNotice, localFirstReminder, noticeDismissed } from "./LocalFirstNotice";
import { WhenPicker } from "./WhenPicker";

/** Remind me (H): the first-time notice, the time picker, then archive-until. */
export function useRemind(onDone?: () => void) {
  const [refs, setRefs] = useState<ThreadRef[] | null>(null);
  const [step, setStep] = useState<"notice" | "pick" | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const start = useCallback(async (r: ThreadRef[]) => {
    if (!r.length) return;
    const seen = await noticeDismissed("remind");
    setDismissed(seen);
    setRefs(r);
    setStep(seen ? "pick" : "notice");
  }, []);

  const close = () => {
    setStep(null);
    setRefs(null);
  };

  const pick = async (until: number) => {
    const r = refs ?? [];
    close();
    try {
      for (const t of r) await call("thread_remind", { account: t.account, id: t.id, until });
    } catch (e) {
      toast(errorMessage(e));
      return;
    }
    onDone?.();
    offerUndo(`Back ${whenLabel(until, now())}`, async () => {
      for (const t of r) await call("thread_remind_cancel", { account: t.account, id: t.id });
    });
  };

  const element = (
    <>
      <LocalFirstNotice
        feature="remind"
        open={step === "notice"}
        onAlternative={close}
        onContinue={() => setStep("pick")}
        onCancel={close}
      />
      <WhenPicker
        open={step === "pick"}
        title="Remind me"
        note={dismissed ? localFirstReminder("remind") : "It leaves the inbox now and comes back on this Mac."}
        onPick={(at) => void pick(at)}
        onCancel={close}
      />
    </>
  );
  return { start, element };
}
