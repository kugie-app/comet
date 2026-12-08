// Browser fixture mode: answers IPC calls from memory so every screen can be developed and
// screenshotted without Tauri, Google or the Keychain. Never used inside the app.
import type { Args, CommandName, Result } from "../lib/ipc";
import type { Account, ClientStatus } from "../lib/types";

export const fixtureEvents = new EventTarget();

const params = new URLSearchParams(window.location.search);
/** ?fixture=empty starts with no client and no accounts (first launch). */
const empty = params.get("fixture") === "empty";

const db = {
  client: (empty ? null : "4821…9q3e.apps.googleusercontent.com") as string | null,
  accounts: (empty
    ? []
    : [
        account("you@kugie.app", "Work", 1, 0),
        account("you@gmail.com", "Personal", 2, 1),
      ]) as Account[],
};

function account(id: string, name: string, color: number, position: number): Account {
  return {
    id,
    name,
    domain: id.split("@")[1]!,
    color,
    position,
    historyId: "1",
    syncedAt: Date.now(),
    syncState: "ready",
    syncError: null,
  };
}

function emit(name: string) {
  fixtureEvents.dispatchEvent(new Event(name));
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Handlers = { [C in CommandName]: (args: Args<C>) => Promise<Result<C>> | Result<C> };

const handlers: Handlers = {
  oauth_client_status: (): ClientStatus => ({ configured: db.client !== null, clientIdHint: db.client }),
  oauth_client_set: ({ clientId }) => {
    if (!clientId.endsWith(".apps.googleusercontent.com")) {
      throw { kind: "invalid", message: "A client ID ends with .apps.googleusercontent.com" };
    }
    db.client = `${clientId.slice(0, 4)}…${clientId.split(".")[0]!.slice(-4)}.apps.googleusercontent.com`;
    return { configured: true, clientIdHint: db.client };
  },
  accounts_list: () => db.accounts,
  account_connect: async () => {
    await delay(1200);
    const n = db.accounts.length;
    const id = n === 0 ? "you@kugie.app" : n === 1 ? "you@gmail.com" : `you${n}@studio.example`;
    const a = account(id, n === 0 ? "Work" : n === 1 ? "Personal" : "Studio", (n % 3) + 1, n);
    db.accounts.push(a);
    emit("accounts-changed");
    return a;
  },
  account_disconnect: ({ id }) => {
    db.accounts = db.accounts.filter((a) => a.id !== id);
    emit("accounts-changed");
    return null;
  },
  account_rename: ({ id, name }) => {
    const a = db.accounts.find((x) => x.id === id);
    if (a) a.name = name;
    emit("accounts-changed");
    return null;
  },
};

export async function fixtureCall<C extends CommandName>(cmd: C, args: Args<C>): Promise<Result<C>> {
  const h = handlers[cmd] as (a: Args<C>) => Promise<Result<C>> | Result<C>;
  return structuredClone(await h(args));
}
