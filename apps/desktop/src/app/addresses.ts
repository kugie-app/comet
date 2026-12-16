import { useEffect, useState } from "react";
import { call } from "../lib/ipc";
import type { Addr, Thread } from "../lib/types";
import { accountColor } from "./accounts/common";

/**
 * The addresses mail comes in on besides the account's own (Google Groups, aliases,
 * plus-addresses), and what the user set for each in Settings: a name, a colour, or no chip.
 */
export type AddressPref = { name?: string; color?: number; hidden?: boolean };
export type AddressPrefs = Record<string, AddressPref>;

export const ADDRESSES_KEY = "addresses";
const CHANGED = "comet:addresses-changed";

export function parsePrefs(raw: string | null | undefined): AddressPrefs {
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === "object" ? (v as AddressPrefs) : {};
  } catch {
    return {};
  }
}

export function useAddressPrefs(): AddressPrefs {
  const [prefs, setPrefs] = useState<AddressPrefs>({});
  useEffect(() => {
    const load = () => call("setting_get", { key: ADDRESSES_KEY }).then((r) => setPrefs(parsePrefs(r)), () => {});
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, []);
  return prefs;
}

export async function saveAddressPref(email: string, pref: AddressPref): Promise<void> {
  const prefs = parsePrefs(await call("setting_get", { key: ADDRESSES_KEY }));
  prefs[email] = pref;
  await call("setting_set", { key: ADDRESSES_KEY, value: JSON.stringify(prefs) });
  window.dispatchEvent(new Event(CHANGED));
}

/** "Company" for the group, "shop" for you+shop@, otherwise the part before the @. */
export function addressLabel(via: Addr, prefs: AddressPrefs = {}): string {
  const set = prefs[via.email]?.name?.trim();
  if (set) return set;
  if (via.name.trim()) return via.name.trim();
  const local = via.email.split("@")[0] ?? via.email;
  const plus = local.split("+")[1];
  return plus || local;
}

/** The chip a row shows, or none: no address, or the user hid it. */
export function addressTag(t: Pick<Thread, "via">, prefs: AddressPrefs): { label: string; color?: string } | undefined {
  if (!t.via || prefs[t.via.email]?.hidden) return undefined;
  const color = prefs[t.via.email]?.color;
  return { label: addressLabel(t.via, prefs), color: color ? accountColor(color) : undefined };
}

/**
 * The subject without the "[company] " prefix a group adds, now that the chip says it.
 * Only a prefix naming this address is removed.
 */
export function subjectWithoutTag(subject: string, via: Addr | null | undefined, prefs: AddressPrefs = {}): string {
  if (!via) return subject;
  const names = [addressLabel(via, prefs), via.name, via.email.split("@")[0] ?? ""]
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  const m = /^\s*\[([^\]]+)\]\s*/.exec(subject);
  if (!m || !names.includes(m[1].trim().toLowerCase())) return subject;
  const rest = subject.slice(m[0].length);
  return rest || subject;
}
