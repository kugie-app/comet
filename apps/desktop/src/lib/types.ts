// Mirrors the Rust types in src-tauri (serde camelCase).

export type Account = {
  id: string;
  name: string;
  domain: string;
  color: number;
  position: number;
  historyId: string | null;
  syncedAt: number | null;
  syncState: "new" | "initial" | "ready" | "error";
  syncError: string | null;
};

export type ClientStatus = {
  configured: boolean;
  clientIdHint: string | null;
};

export type CmdError = {
  kind: "revoked" | "no_client" | "not_connected" | "oauth" | "offline" | "invalid" | "store" | "error";
  message: string;
};

export function isCmdError(e: unknown): e is CmdError {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

export function errorMessage(e: unknown): string {
  if (isCmdError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
