import { invoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { timed } from "./diag";
import type {
  Account,
  AccountStats,
  InboxAddress,
  AiPatch,
  AiSettings,
  SortReport,
  UsageReport,
  DisconnectPreview,
  Disconnected,
  Action,
  Addr,
  ClientStatus,
  Draft,
  Queued,
  StagedFile,
  Thread,
  ThreadDetail,
  ThreadKind,
  ThreadRef,
  Unsubscribed,
  View,
} from "./types";

/** True inside the Tauri app; false in a plain browser, where the fixture backend answers. */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Commands = {
  oauth_client_status: { args: Record<string, never>; result: ClientStatus };
  oauth_client_set: { args: { clientId: string; clientSecret: string }; result: ClientStatus };
  accounts_list: { args: Record<string, never>; result: Account[] };
  account_connect: { args: { loginHint?: string | null }; result: Account };
  account_connect_cancel: { args: Record<string, never>; result: null };
  account_disconnect_preview: { args: { id: string }; result: DisconnectPreview };
  account_disconnect: { args: { id: string; revoke?: boolean }; result: Disconnected };
  account_rename: { args: { id: string; name: string }; result: null };
  account_set_color: { args: { id: string; color: number }; result: null };
  account_make_default: { args: { id: string }; result: null };
  account_stats: { args: { id: string }; result: AccountStats };
  account_resync: { args: { id: string }; result: null };
  threads_list: { args: { view: View; account?: string | null }; result: Thread[] };
  thread_get: { args: { account: string; id: string }; result: ThreadDetail };
  threads_act: { args: { threads: ThreadRef[]; action: Action }; result: null };
  sync_now: { args: { wait?: boolean }; result: null };
  app_restart: { args: Record<string, never>; result: null };
  addresses_list: { args: Record<string, never>; result: InboxAddress[] };
  cache_stats: { args: Record<string, never>; result: { messages: number } };
  sender_move: { args: { email: string; kind: ThreadKind | "muted" }; result: number };
  sender_unsubscribe: { args: { account: string; messageId: string }; result: Unsubscribed };
  message_inline_images: { args: { account: string; messageId: string }; result: Record<string, string> };
  attachment_open: {
    args: { account: string; messageId: string; index: number; mode: "quickLook" | "save" };
    result: string;
  };
  images_allow_sender: { args: { email: string }; result: null };
  images_allowed: { args: { email: string }; result: boolean };
  contacts_search: { args: { query: string }; result: Addr[] };
  compose_attach: { args: { filename: string; mime: string; data: string }; result: StagedFile };
  compose_attach_path: { args: { path: string }; result: StagedFile };
  compose_detach: { args: { id: string }; result: null };
  draft_save: { args: { draft: Draft }; result: string };
  draft_discard: { args: { account: string; draftId: string }; result: null };
  send_queue: { args: { draft: Draft; sendAt?: number | null }; result: Queued };
  send_cancel: { args: { id: string }; result: Draft | null };
  outbox_list: { args: Record<string, never>; result: Queued[] };
  setting_get: { args: { key: string }; result: string | null };
  setting_set: { args: { key: string; value: string }; result: null };
  search_local: { args: { query: string }; result: Thread[] };
  search_gmail: { args: { query: string }; result: Thread[] };
  thread_remind: { args: { account: string; id: string; until: number }; result: null };
  thread_remind_cancel: { args: { account: string; id: string }; result: null };
  ai_settings: { args: Record<string, never>; result: AiSettings };
  ai_update: { args: { patch: AiPatch }; result: AiSettings };
  ai_set_key: { args: { key: string }; result: AiSettings };
  ai_remove_key: { args: Record<string, never>; result: AiSettings };
  ai_sort_now: { args: Record<string, never>; result: SortReport };
  ai_write: { args: { account: string; threadId?: string | null; instruction: string; draft: string }; result: string };
  ai_summary: { args: { account: string; threadId: string }; result: string | null };
  ai_usage: { args: { days: number }; result: UsageReport };
  reminders_list: { args: Record<string, never>; result: { account: string; id: string; until: number; subject: string }[] };
  diag_ping: { args: Record<string, never>; result: null };
  diag_report: { args: Record<string, never>; result: string };
  crash_reports_status: { args: Record<string, never>; result: CrashReports };
  crash_test: { args: Record<string, never>; result: boolean };
};

/** Whether this build can send crash reports, what the user answered, and whether it runs now. */
export type CrashReports = { available: boolean; consent: "on" | "off" | null; active: boolean };

export type CommandName = keyof Commands;
export type Args<C extends CommandName> = Commands[C]["args"];
export type Result<C extends CommandName> = Commands[C]["result"];

/** Calls a Rust command. Slow, stuck and failed calls are logged (see `timed`). */
export async function call<C extends CommandName>(cmd: C, args?: Args<C>): Promise<Result<C>> {
  if (inTauri) return timed(cmd, () => invoke<Result<C>>(cmd, args ?? {}));
  const { fixtureCall } = await import("../fixtures/backend");
  return fixtureCall(cmd, (args ?? {}) as Args<C>);
}

export type EventName = "oauth-started" | "accounts-changed" | "mail-changed" | "sync-progress" | "outbox-sent" | "outbox-failed" | "reminders-returned" | "update-ready" | "open-mailto" | "link-open-failed";

export async function listen<T = unknown>(event: EventName, handler: (payload: T) => void): Promise<() => void> {
  if (inTauri) return tauriListen<T>(event, (e) => handler(e.payload));
  const { fixtureEvents } = await import("../fixtures/backend");
  const h = (e: Event) => handler((e as CustomEvent<T>).detail);
  fixtureEvents.addEventListener(event, h);
  return () => fixtureEvents.removeEventListener(event, h);
}
