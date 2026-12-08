import { useEffect, useRef } from "react";

export type KeyMap = Record<string, (e: KeyboardEvent) => void>;

/** "shift+e", "shift+arrowdown", "ctrl+1", "mod+k" (⌘ on macOS), "?" — normalised from a KeyboardEvent. */
export function keyName(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.metaKey) parts.push("mod");
  if (e.ctrlKey) parts.push("ctrl");
  if (e.altKey) parts.push("alt");
  let key = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  // Shifted punctuation keeps its own name ("?", "#"); shifted letters and named keys
  // (arrows, Enter) become "shift+x".
  if (e.shiftKey && (/^[a-z]$/.test(key) || e.key.length > 1)) parts.push("shift");
  if (e.code.startsWith("Digit") && (e.ctrlKey || e.metaKey)) key = e.code.slice(5);
  if (key === " ") key = "space";
  parts.push(key);
  return parts.join("+");
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

/** Keys that start a two-key sequence, like G then I for the inbox. */
const PREFIXES = new Set(["g"]);
let prefix: { key: string; at: number } | null = null;
/** The sequence ("g i") an event completes, decided once per event before any handler runs. */
const sequences = new WeakMap<KeyboardEvent, string | "prefix">();

if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || ["Shift", "Meta", "Control", "Alt"].includes(e.key)) return;
      const name = keyName(e);
      const live = prefix && Date.now() - prefix.at < 1500;
      if (live && prefix) {
        sequences.set(e, `${prefix.key} ${name}`);
        prefix = null;
      } else if (PREFIXES.has(name) && !typing(e.target)) {
        prefix = { key: name, at: Date.now() };
        sequences.set(e, "prefix");
      } else {
        prefix = null;
      }
    },
    true,
  );
}

/**
 * Window-level shortcuts. Plain keys are ignored while typing; chords with ⌘ or ⌃ still fire.
 * The latest map is always used, so handlers can close over fresh state.
 */
export function useKeys(map: KeyMap, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const name = keyName(e);
      const chord = e.metaKey || e.ctrlKey;
      if (!chord && typing(e.target)) return;
      // Radix dialogs and menus own the keyboard while open.
      if (!chord && document.querySelector("[role=dialog][data-state=open], [role=menu][data-state=open]")) return;
      const seq = sequences.get(e);
      if (seq === "prefix") return;
      const handler = ref.current[seq ?? name];
      if (handler) {
        e.preventDefault();
        handler(e);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [enabled]);
}
