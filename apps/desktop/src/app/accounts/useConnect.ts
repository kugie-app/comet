import { useCallback, useEffect, useRef, useState } from "react";
import { call, listen } from "../../lib/ipc";
import type { Account } from "../../lib/types";

export type ConnectState =
  | { phase: "idle" }
  | { phase: "waiting"; url: string | null }
  | { phase: "connected"; account: Account }
  | { phase: "error"; message: string };

/** "127.0.0.1:53682", read from the consent URL's redirect_uri. */
export function listeningOn(url: string | null): string | null {
  if (!url) return null;
  try {
    const redirect = new URL(url).searchParams.get("redirect_uri");
    return redirect ? new URL(redirect).host : null;
  } catch {
    return null;
  }
}

/**
 * Signing in to Google through the browser. Rust opens the consent page and announces its URL
 * with `oauth-started`, so the dialog can reopen or copy it; cancel() stops the wait.
 */
export function useConnect(onConnected?: (a: Account) => void) {
  const [state, setState] = useState<ConnectState>({ phase: "idle" });
  const run = useRef(0);
  const connected = useRef(onConnected);
  connected.current = onConnected;

  useEffect(() => {
    let off: (() => void) | undefined;
    let dead = false;
    listen<{ url: string }>("oauth-started", ({ url }) =>
      setState((s) => (s.phase === "waiting" ? { phase: "waiting", url } : s)),
    ).then((f) => (dead ? f() : (off = f)));
    return () => {
      dead = true;
      off?.();
    };
  }, []);

  const start = useCallback(async (loginHint?: string | null) => {
    const mine = ++run.current;
    setState({ phase: "waiting", url: null });
    try {
      const account = await call("account_connect", { loginHint: loginHint ?? null });
      if (mine !== run.current) return;
      setState({ phase: "connected", account });
      connected.current?.(account);
    } catch (e) {
      if (mine !== run.current) return;
      const err = e as { kind?: string; message?: string };
      if (err.kind === "cancelled") setState({ phase: "idle" });
      else setState({ phase: "error", message: err.message ?? String(e) });
    }
  }, []);

  const cancel = useCallback(() => {
    run.current++;
    setState({ phase: "idle" });
    void call("account_connect_cancel").catch(() => {});
  }, []);

  const reset = useCallback(() => setState({ phase: "idle" }), []);

  return { state, start, cancel, reset };
}
