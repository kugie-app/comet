import { toast } from "@comet/ui";
import { inTauri } from "./ipc";

export type Link = { kind: "web"; url: string } | { kind: "mailto"; url: string };

/**
 * What a link in a message points at, as the browser would read it: mail HTML often pads `href`
 * with spaces or newlines, and uses protocol-relative `//host` links. Anything else
 * (`javascript:`, `cid:`, relative paths, which mean nothing outside the sender's site) is null.
 */
export function classifyLink(raw: string | null | undefined): Link | null {
  const href = (raw ?? "").trim();
  if (/^https?:\/\//i.test(href)) return { kind: "web", url: href };
  if (href.startsWith("//")) return { kind: "web", url: `https:${href}` };
  if (/^mailto:/i.test(href)) return { kind: "mailto", url: href };
  return null;
}

let mailtoHandler: ((url: string) => void) | null = null;

/** The shell registers how a `mailto:` link opens: in Comet's composer. Returns the unregister. */
export function setMailtoHandler(fn: (url: string) => void): () => void {
  mailtoHandler = fn;
  return () => {
    if (mailtoHandler === fn) mailtoHandler = null;
  };
}

/** Opens a web link in the default browser, or a `mailto:` link in the composer. Never rejects. */
export async function openUrl(raw: string): Promise<void> {
  const link = classifyLink(raw);
  if (!link) {
    console.warn("comet: link not opened, unsupported scheme");
    return;
  }
  if (link.kind === "mailto") {
    if (mailtoHandler) mailtoHandler(link.url);
    else console.warn("comet: mailto link with no composer to open it");
    return;
  }
  try {
    if (inTauri) {
      const { openUrl: open } = await import("@tauri-apps/plugin-opener");
      await open(link.url);
    } else {
      window.open(link.url, "_blank", "noopener");
    }
  } catch (e) {
    // Never fail silently: the user clicked and expects something to happen.
    console.error("comet: opening a link failed", e);
    toast("Couldn't open the link in your browser");
  }
}
