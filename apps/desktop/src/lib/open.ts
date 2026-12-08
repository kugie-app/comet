import { inTauri } from "./ipc";

/** Opens a URL in the default browser. */
export async function openUrl(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (inTauri) {
    const { openUrl: open } = await import("@tauri-apps/plugin-opener");
    await open(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}
