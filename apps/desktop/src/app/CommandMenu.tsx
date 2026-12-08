import {
  Command,
  CommandGroup,
  CommandInputBare,
  CommandItem,
  CommandList,
  CommandShortcut,
  Dialog,
  DialogContent,
  DialogTitle,
  Icon,
} from "@comet/ui";
import { useEffect, useMemo, useState } from "react";
import { call } from "../lib/ipc";
import type { Thread } from "../lib/types";
import { type Command as Cmd, type CommandGroup as Group, matchLabel } from "./commands";
import { threadSender } from "./data";

const ORDER: Group[] = ["Actions", "Go to", "Mail", "Accounts"];
/** With a query, each group shows its best few. */
const CAP: Partial<Record<Group, number>> = { Actions: 5, "Go to": 4, Accounts: 3 };

// Paper: 06 Command menu (aXR)
export function CommandMenu({
  open,
  onOpenChange,
  context,
  commands,
  onOpenThread,
  onSearch,
  initialQuery = "",
}: {
  initialQuery?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  context: string[] | null;
  commands: Cmd[];
  onOpenThread: (t: Thread, list: Thread[]) => void;
  onSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [hits, setHits] = useState<Thread[]>([]);
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      call("search_local", { query: q }).then((r) => live && setHits(r), () => {});
    }, 80);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const shown = useMemo(() => {
    const out: { cmd: Cmd; parts: [string, string, string] }[] = [];
    for (const cmd of commands) {
      const parts = matchLabel(cmd.label, query);
      if (parts) out.push({ cmd, parts });
    }
    const q = query.trim();
    for (const t of hits.slice(0, 5)) {
      out.push({
        cmd: {
          id: `mail/${t.accountId}/${t.id}`,
          group: "Mail",
          label: `${threadSender(t)} · ${t.subject}`,
          icon: "mail",
          run: () => onOpenThread(t, hits),
        },
        parts: [`${threadSender(t)} · ${t.subject}`, "", ""],
      });
    }
    if (q) {
      out.push({
        cmd: { id: "search", group: "Go to", label: `Search all mail for “${q}”`, icon: "search", shortcut: "↵", run: () => onSearch(q) },
        parts: ["Search all mail for “", q, "”"],
      });
    }
    return out;
  }, [commands, hits, query, onOpenThread, onSearch]);

  const visible = useMemo(() => {
    const q = query.trim();
    const out: typeof shown = [];
    for (const g of ORDER) {
      let items = shown.filter((x) => x.cmd.group === g);
      // "Search all mail" leads Go to.
      items = [...items.filter((x) => x.cmd.id === "search"), ...items.filter((x) => x.cmd.id !== "search")];
      out.push(...(q && CAP[g] ? items.slice(0, CAP[g]) : items));
    }
    return out;
  }, [shown, query]);
  const [value, setValue] = useState("");
  useEffect(() => {
    if (!visible.some((x) => x.cmd.id === value)) setValue(visible[0]?.cmd.id ?? "");
  }, [visible, value]);

  const run = (c: Cmd) => {
    onOpenChange(false);
    // Let the dialog close first, so the action's own UI (a picker, a composer) can take focus.
    setTimeout(c.run, 0);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="top-28 w-[620px] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <Command shouldFilter={false} loop value={value} onValueChange={setValue}>
          {context && context.length > 0 && (
            <div className="flex px-3.5 pt-3">
              <div className="flex h-[22px] items-center gap-1.5 rounded-row bg-white/[0.05] px-2 text-meta text-ink-soft">
                {context.map((c, i) => (
                  <span key={i} className="flex items-center gap-1.5">
                    {i > 0 && <span className="text-ink-faint">·</span>}
                    <span className="max-w-[260px] truncate">{c}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line px-4">
            <CommandInputBare
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search mail or run a command"
              className="flex-1 bg-transparent text-body tracking-[-0.011em] text-ink outline-none placeholder:text-ink-faint"
            />
            {query.trim() && (
              <span className="text-meta text-ink-faint">
                {visible.length} {visible.length === 1 ? "result" : "results"}
              </span>
            )}
          </div>
          <CommandList className="px-1.5 pt-1.5 pb-2">
            {ORDER.map((g) => {
              const items = visible.filter((s) => s.cmd.group === g);
              if (!items.length) return null;
              return (
                <CommandGroup key={g} heading={g}>
                  {items.map(({ cmd, parts }) => (
                    <CommandItem key={cmd.id} value={cmd.id} onSelect={() => run(cmd)}>
                      {cmd.icon && <Icon name={cmd.icon} />}
                      <span className="min-w-0 flex-1 truncate">
                        {parts[0]}
                        {parts[1] && <span className="text-ink">{parts[1]}</span>}
                        {parts[2]}
                      </span>
                      {cmd.shortcut && <CommandShortcut>{cmd.shortcut}</CommandShortcut>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
          <div className="flex h-row shrink-0 items-center gap-4 border-t border-line px-4 text-meta text-ink-faint">
            <span>↑↓ to move</span>
            <span>↵ to run</span>
            <span className="flex-1" />
            <span>
              Tip: type <span className="font-mono text-ink-soft">from:</span> to search by sender
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
