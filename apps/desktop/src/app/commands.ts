import type { IconName } from "@comet/ui";
import { createContext, useContext, useEffect } from "react";

export type CommandGroup = "Actions" | "Go to" | "Accounts" | "Mail";

export type Command = {
  id: string;
  group: CommandGroup;
  label: string;
  icon?: IconName;
  shortcut?: string;
  run: () => void;
};

/** What the current screen offers ⌘K: what is selected, and what can be done with it. */
export type ScreenCommands = { context: string[] | null; commands: Command[] };

export const RegisterCommands = createContext<(c: ScreenCommands) => void>(() => {});

/** Called by each screen on every render; ⌘K reads the latest when it opens. */
export function useScreenCommands(c: ScreenCommands) {
  const set = useContext(RegisterCommands);
  useEffect(() => set(c));
}

/** Case-insensitive substring match; returns the label split around the first match. */
export function matchLabel(label: string, query: string): [string, string, string] | null {
  const q = query.trim().toLowerCase();
  if (!q) return [label, "", ""];
  const i = label.toLowerCase().indexOf(q);
  if (i < 0) {
    // Every word of the query starts a word of the label: "arch not" → "Archive … Notifications".
    const words = q.split(/\s+/);
    const lw = label.toLowerCase().split(/\s+/);
    return words.every((w) => lw.some((l) => l.startsWith(w))) ? [label, "", ""] : null;
  }
  return [label.slice(0, i), label.slice(i, i + q.length), label.slice(i + q.length)];
}
