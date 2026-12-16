import { Dialog, DialogContent, DialogTitle, Kbd } from "@comet/ui";

const SECTIONS: { title: string; keys: [string, string][] }[] = [
  {
    title: "Move",
    keys: [
      ["J  K", "Next and previous"],
      ["↵", "Open"],
      ["⇧J  ⇧K", "Select several (or ⇧↑ ⇧↓)"],
      ["Esc  ⌘[", "Back"],
      ["G I", "Inbox"],
      ["G S", "Starred"],
      ["/  ⌘K", "Search or run a command"],
    ],
  },
  {
    title: "Triage",
    keys: [
      ["E", "Archive"],
      ["⇧E", "Archive the whole stack"],
      ["S", "Star"],
      ["H", "Remind me"],
      ["#", "Trash"],
      ["U  ⇧U", "Mark unread, mark read"],
      ["Z", "Undo"],
    ],
  },
  {
    title: "Write",
    keys: [
      ["C", "New message"],
      ["R  ⇧R", "Reply, reply all"],
      ["F", "Forward"],
      ["⌘↵", "Send"],
      ["⌘⇧L", "Send later"],
      ["⌘J", "Write with AI"],
    ],
  },
  {
    title: "Accounts and reading",
    keys: [
      ["⌃1…⌃9", "Only one account"],
      ["⌃0", "All accounts"],
      ["⇧A", "Only mail to one address, in turn"],
      ["⌘,", "Settings"],
      ["I", "Load images"],
      ["Space", "Quick Look the attachment"],
      ["U", "Unsubscribe, in a stack"],
      ["?", "This sheet"],
    ],
  },
];

/** Every shortcut, in four columns of related keys. Shared by the ? sheet and Settings › Shortcuts. */
export function ShortcutGrid() {
  return (
    <div className="grid grid-cols-2 gap-x-8 gap-y-5">
      {SECTIONS.map((s) => (
        <section key={s.title} className="flex flex-col gap-1.5">
          <h3 className="text-meta font-medium text-ink-faint">{s.title}</h3>
          {s.keys.map(([k, label]) => (
            <div key={label} className="flex h-6 items-center gap-3 text-ui text-ink-2">
              <span className="flex-1">{label}</span>
              <span className="flex gap-1">
                {k.split("  ").map((x) => (
                  <Kbd key={x}>{x}</Kbd>
                ))}
              </span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

export function CheatSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="w-[640px] gap-5">
        <DialogTitle className="text-ui font-medium tracking-ui text-ink">Keyboard shortcuts</DialogTitle>
        <ShortcutGrid />
      </DialogContent>
    </Dialog>
  );
}
