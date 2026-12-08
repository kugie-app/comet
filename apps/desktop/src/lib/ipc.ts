import { invoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import type { Account, ClientStatus } from "./types";

/** True inside the Tauri app; false in a plain browser, where the fixture backend answers. */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Commands = {
  oauth_client_status: { args: Record<string, never>; result: ClientStatus };
  oauth_client_set: { args: { clientId: string; clientSecret: string }; result: ClientStatus };
  accounts_list: { args: Record<string, never>; result: Account[] };
  account_connect: { args: { loginHint?: string | null }; result: Account };
  account_disconnect: { args: { id: string }; result: null };
  account_rename: { args: { id: string; name: string }; result: null };
};

export type CommandName = keyof Commands;
export type Args<C extends CommandName> = Commands[C]["args"];
export type Result<C extends CommandName> = Commands[C]["result"];

export async function call<C extends CommandName>(cmd: C, args?: Args<C>): Promise<Result<C>> {
  if (inTauri) return invoke<Result<C>>(cmd, args ?? {});
  const { fixtureCall } = await import("../fixtures/backend");
  return fixtureCall(cmd, (args ?? {}) as Args<C>);
}

export type EventName = "accounts-changed";

export async function listen(event: EventName, handler: () => void): Promise<() => void> {
  if (inTauri) return tauriListen(event, handler);
  const { fixtureEvents } = await import("../fixtures/backend");
  fixtureEvents.addEventListener(event, handler);
  return () => fixtureEvents.removeEventListener(event, handler);
}
