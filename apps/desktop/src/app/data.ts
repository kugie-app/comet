import type { ChipAccount, StackKind } from "@comet/ui";
import { useCallback, useEffect, useState } from "react";
import { call, listen } from "../lib/ipc";
import type { Account, SyncProgress, Thread, View } from "../lib/types";

export function chipAccount(a: Account): ChipAccount {
  return { id: a.id, name: a.name, domain: a.domain, color: `var(--color-account-${((a.color - 1) % 3) + 1})` };
}

export function useEvent<T>(event: Parameters<typeof listen>[0], handler: (p: T) => void) {
  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    listen<T>(event, handler).then((f) => {
      if (cancelled) f();
      else off = f;
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, [event, handler]);
}

export function useAccounts() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const reload = useCallback(() => {
    call("accounts_list").then(setAccounts, () => setAccounts([]));
  }, []);
  useEffect(reload, [reload]);
  useEvent("accounts-changed", reload);
  return { accounts, reload };
}

export function useThreads(view: View, account: string | null) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const reload = useCallback(() => {
    call("threads_list", { view, account }).then(setThreads, () => setThreads([]));
  }, [view, account]);
  useEffect(reload, [reload]);
  useEvent("mail-changed", reload);
  return { threads, reload };
}

/** Latest first-sync progress per account, kept after it finishes so rows can show totals. */
export function useAccountProgress() {
  const [byAccount, setByAccount] = useState<Record<string, SyncProgress>>({});
  const on = useCallback((p: SyncProgress) => setByAccount((m) => ({ ...m, [p.accountId]: p })), []);
  useEvent("sync-progress", on);
  return byAccount;
}

export function useSyncProgress() {
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const on = useCallback((p: SyncProgress) => setProgress(p.done >= p.total ? null : p), []);
  useEvent("sync-progress", on);
  return progress;
}

export type Stack = {
  kind: StackKind;
  threads: Thread[];
  senders: string[];
  unread: number;
};

export const STACK_ORDER: StackKind[] = ["newsletters", "notifications", "receipts", "social", "updates"];

/** Splits the inbox into conversations with people and stacks, as the inbox shows them. */
export function groupInbox(threads: Thread[]): { people: Thread[]; stacks: Stack[] } {
  const people = threads.filter((t) => t.kind === "person");
  const stacks: Stack[] = [];
  for (const kind of STACK_ORDER) {
    const ts = threads.filter((t) => t.kind === kind);
    if (ts.length === 0) continue;
    const senders: string[] = [];
    for (const t of ts) {
      const name = t.lastFromName || t.lastFromEmail;
      if (!senders.includes(name)) senders.push(name);
    }
    stacks.push({ kind, threads: ts, senders, unread: ts.filter((t) => t.unread).length });
  }
  return { people, stacks };
}

/** "Weekly Brief, Design Notes, The Margin, Stratechery and 14 more" */
export function senderSummary(senders: string[], shown = 4): string {
  if (senders.length <= shown) return senders.join(", ");
  return `${senders.slice(0, shown).join(", ")} and ${senders.length - shown} more`;
}

/** Row label for a conversation: "Ayu Pratiwi", or "Mira, Theo" for group threads. */
export function threadSender(t: Thread): string {
  const others = t.participants.filter((p) => p !== "You");
  if (others.length === 0) return "You";
  if (others.length === 1) return others[0]!;
  return others.map((p) => p.split(" ")[0]).join(", ");
}
