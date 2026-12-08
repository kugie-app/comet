import { Button, Field, Icon, Input } from "@comet/ui";
import { useRef, useState } from "react";
import { call } from "../../lib/ipc";
import { openUrl } from "../../lib/open";

export const GOOGLE_CLOUD_CREDENTIALS = "https://console.cloud.google.com/apis/credentials";

/** A client ID Google issued for an installed app. */
export const looksLikeClientId = (id: string) => /^[\w-]+\.apps\.googleusercontent\.com$/.test(id.trim());

/**
 * Reads the `client_secret_….json` Google offers to download when it creates the client. Desktop
 * clients sit under "installed", web clients under "web".
 */
export function readClientJson(text: string): { clientId: string; clientSecret: string } | null {
  try {
    const v = JSON.parse(text) as Record<string, { client_id?: unknown; client_secret?: unknown } | undefined>;
    const c = v.installed ?? v.web;
    if (typeof c?.client_id !== "string" || typeof c.client_secret !== "string") return null;
    return { clientId: c.client_id.trim(), clientSecret: c.client_secret.trim() };
  } catch {
    return null;
  }
}

/**
 * The bring-your-own Google OAuth client: ID and secret go to the Keychain through Rust and are
 * never read back. Paper: Onboarding 2/4, the card on the right.
 */
export function ClientForm({
  submitLabel,
  onSaved,
  onClientIdChange,
}: {
  submitLabel: string;
  onSaved: () => void;
  onClientIdChange?: (id: string) => void;
}) {
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const file = useRef<HTMLInputElement>(null);

  const save = async (id = clientId, sec = secret) => {
    setBusy(true);
    setError(null);
    try {
      await call("oauth_client_set", { clientId: id.trim(), clientSecret: sec.trim() });
      setSecret("");
      onSaved();
    } catch (e) {
      setError((e as { message?: string }).message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  /** Fills both fields from Google's JSON file and saves them in one go. */
  const load = async (f: File | undefined) => {
    if (!f) return;
    const text = await new Promise<string>((done) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result ?? ""));
      r.onerror = () => done("");
      r.readAsText(f);
    });
    const c = readClientJson(text);
    if (!c) {
      setError("That file has no client ID and secret. Download the JSON from your OAuth client in Google Cloud.");
      return;
    }
    setClientId(c.clientId);
    setSecret(c.clientSecret);
    onClientIdChange?.(c.clientId);
    await save(c.clientId, c.clientSecret);
  };

  return (
    <form
      className="flex flex-col gap-[18px]"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex items-start gap-2.5 rounded-control border border-dashed border-line-strong bg-white/[0.03] px-3 py-2.5">
        <Icon name="info" className="mt-0.5 text-ink-soft" />
        <p className="text-meta leading-[18px] text-ink-soft">
          Pick <span className="font-medium text-ink">Desktop app</span> as the type. There's no redirect URI to set: Comet signs in
          through a one-time port on this Mac.
        </p>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        aria-label="Google client JSON file"
        className="hidden"
        onChange={(e) => {
          void load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Button type="button" variant="secondary" disabled={busy} onClick={() => file.current?.click()}>
        Load the JSON file from Google
      </Button>
      <div className="-my-1.5 flex items-center gap-3 text-meta text-ink-faint">
        <span className="h-px flex-1 bg-line" />
        or paste them
        <span className="h-px flex-1 bg-line" />
      </div>
      <Field label="Client ID">
        <Input
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            onClientIdChange?.(e.target.value);
          }}
          placeholder="123456-abc.apps.googleusercontent.com"
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
        />
      </Field>
      <Field label="Client secret" hint="Stored in your macOS Keychain. Never leaves this Mac." error={error}>
        <Input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="GOCSPX-…"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!!error}
          className="font-mono"
        />
      </Field>
      <div className="flex items-center gap-2.5 pt-1">
        <Button type="submit" disabled={busy || !clientId.trim() || !secret.trim()}>
          {submitLabel}
        </Button>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void openUrl(GOOGLE_CLOUD_CREDENTIALS)}
          className="text-meta font-medium text-ink-soft outline-none hover:text-ink-2 focus-visible:underline"
        >
          Open Google Cloud ↗
        </button>
      </div>
      <p className="border-t border-line pt-3.5 text-meta leading-[18px] text-ink-faint">
        Using a Google Workspace address? Your admin may need to allow this client under Security → API controls. Comet will tell
        you if Google blocks it.
      </p>
    </form>
  );
}
