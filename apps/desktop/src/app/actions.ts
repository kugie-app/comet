import { toast } from "@comet/ui";
import { call } from "../lib/ipc";
import type { Action, ThreadRef } from "../lib/types";
import { errorMessage } from "../lib/types";

const inverse: Partial<Record<Action, Action>> = {
  archive: "unarchive",
  unarchive: "archive",
  star: "unstar",
  unstar: "star",
  trash: "untrash",
  untrash: "trash",
  markRead: "markUnread",
  markUnread: "markRead",
};

/** What Z undoes: the last action, or a message still in its undo-send window. */
let last: (() => Promise<void>) | null = null;

/** Shows a toast with Undo (Z) that runs `fn`. */
export function offerUndo(message: string, fn: () => Promise<void>, duration?: number) {
  last = fn;
  toast(message, { duration, action: { label: "Undo  Z", onClick: () => void undo() } });
}

/**
 * Runs an action, shows the Paper toast with Undo (Z), and remembers it for `undo()`.
 * Optimistic: the toast and Undo are there at once. The backend applies the action to the
 * cache and queues it for Gmail, so only a local failure comes back, and then it is shown.
 */
export async function act(threads: ThreadRef[], action: Action, message?: string) {
  if (threads.length === 0) return;
  const back = inverse[action];
  const revert = back ? () => call("threads_act", { threads, action: back }).then(() => {}) : null;
  if (message && revert) offerUndo(message, revert);
  else {
    last = revert;
    if (message) toast(message);
  }
  try {
    await call("threads_act", { threads, action });
  } catch (e) {
    if (last === revert) last = null;
    toast(errorMessage(e));
  }
}

export async function undo() {
  if (!last) return;
  const fn = last;
  last = null;
  toast.dismiss();
  await fn();
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
}
