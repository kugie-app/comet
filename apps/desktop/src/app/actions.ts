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

let last: { threads: ThreadRef[]; action: Action } | null = null;

/** Runs an action, shows the Paper toast with Undo (Z), and remembers it for `undo()`. */
export async function act(threads: ThreadRef[], action: Action, message?: string) {
  if (threads.length === 0) return;
  try {
    await call("threads_act", { threads, action });
  } catch (e) {
    toast(errorMessage(e));
    return;
  }
  const back = inverse[action];
  last = back ? { threads, action: back } : null;
  if (message) {
    toast(message, { action: { label: "Undo  Z", onClick: () => void undo() } });
  }
}

export async function undo() {
  if (!last) return;
  const { threads, action } = last;
  last = null;
  await call("threads_act", { threads, action });
  toast.dismiss();
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
}
