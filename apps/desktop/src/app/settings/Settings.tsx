import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  type IconName,
  Switch,
  toast,
} from "@comet/ui";
import { type ReactNode, useEffect, useState } from "react";
import { call, inTauri } from "../../lib/ipc";
import { openUrl } from "../../lib/open";
import { ago } from "../../lib/time";
import type { Account, AccountStats, ClientStatus } from "../../lib/types";
import { AccountAvatar, AccountTag, ColorPicker } from "../accounts/common";
import { ClientForm } from "../accounts/ClientForm";
import { TextButton } from "../accounts/Sheet";
import { ShortcutGrid } from "../CheatSheet";
import { useAccountProgress } from "../data";
import { useKeys } from "../keys";
import { AiPane } from "./Ai";
import { AddressesSection } from "./Addresses";
import { AiUsagePane } from "./AiUsage";
import { CrashReportsRow } from "../CrashReports";
import { DiagnosticsRow } from "./Diagnostics";

export type SettingsSection = "general" | "accounts" | "ai" | "usage" | "shortcuts" | "about";

const SECTIONS: { id: SettingsSection; label: string; icon: IconName }[] = [
  { id: "general", label: "General", icon: "settings" },
  { id: "accounts", label: "Accounts", icon: "user" },
  { id: "ai", label: "AI", icon: "ai" },
  { id: "usage", label: "AI usage", icon: "bars" },
  { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
  { id: "about", label: "About Comet", icon: "info" },
];

/** Paper: 08 Accounts, Settings window. A 220 sidebar and a 640 column, 72 in from the sidebar. */
export function Settings({
  section,
  onSection,
  onBack,
  accounts,
  onAddAccount,
  onDisconnect,
}: {
  section: SettingsSection;
  onSection: (s: SettingsSection) => void;
  onBack: () => void;
  accounts: Account[];
  onAddAccount: () => void;
  onDisconnect: (a: Account) => void;
}) {
  useKeys({ escape: onBack, "mod+[": onBack });
  return (
    <div className="flex min-h-0 flex-1">
      <nav aria-label="Settings" className="flex w-sidebar shrink-0 flex-col border-r border-line bg-sidebar">
        <div data-tauri-drag-region className="flex h-[52px] shrink-0 items-center px-[18px]">
          {!inTauri && (
            <div aria-hidden className="flex items-center gap-2">
              <span className="size-3 rounded-full bg-[#ff5f57]" />
              <span className="size-3 rounded-full bg-[#febc2e]" />
              <span className="size-3 rounded-full bg-[#28c840]" />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 px-[18px] pt-1 pb-4 text-left text-ui text-ink-soft outline-none hover:text-ink-2"
        >
          <Icon name="chevronLeft" />
          <span className="flex-1">Back to inbox</span>
          <span className="text-key leading-3 font-medium text-ink-faint">Esc</span>
        </button>
        <div className="flex flex-col gap-px px-2.5">
          {SECTIONS.map((s) => {
            const on = s.id === section;
            return (
              <button
                key={s.id}
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => onSection(s.id)}
                className={cn(
                  "flex h-[30px] shrink-0 items-center gap-2.5 rounded-row px-2 text-left text-ui font-medium outline-none focus-visible:outline-2 focus-visible:outline-accent",
                  on ? "bg-selected text-ink" : "text-ink-2 hover:bg-hover",
                )}
              >
                <Icon name={s.icon} className={on ? "text-ink" : "text-ink-soft"} />
                <span className="flex-1">{s.label}</span>
                {s.id === "accounts" && <span className="text-meta font-normal text-ink-faint">{accounts.length}</span>}
              </button>
            );
          })}
        </div>
      </nav>
      <main className="min-h-0 flex-1 overflow-y-auto bg-panel">
        <div className={cn("flex flex-col pb-12 pl-[72px]", section === "usage" ? "pt-11" : section === "ai" ? "gap-6 pt-11" : "gap-7 pt-16")}>
          {section === "usage" ? (
            <AiUsagePane accounts={accounts} onTurnOn={() => onSection("ai")} />
          ) : section === "ai" ? (
            <AiPane onUsage={() => onSection("usage")} />
          ) : section === "accounts" ? (
            <AccountsPane accounts={accounts} onAdd={onAddAccount} onDisconnect={onDisconnect} />
          ) : section === "shortcuts" ? (
            <Pane title="Shortcuts" lead="Comet is built to be used from the keyboard. Press ? anywhere for this list.">
              <ShortcutGrid />
            </Pane>
          ) : section === "about" ? (
            <AboutPane />
          ) : (
            <GeneralPane />
          )}
        </div>
      </main>
    </div>
  );
}

function Pane({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <>
      <header className="flex w-[640px] flex-col gap-1.5">
        <h1 className="text-lead leading-8 font-semibold tracking-title text-ink">{title}</h1>
        <p className="text-ui text-ink-soft">{lead}</p>
      </header>
      <div className="w-[640px]">{children}</div>
    </>
  );
}

function syncLine(a: Account, stats: AccountStats | undefined, progress: { done: number; total: number } | undefined) {
  const parts = [a.id];
  if (a.syncState === "error") return { text: `${a.id} · ${a.syncError ?? "Sync stopped"}`, error: true };
  if (a.syncState === "initial" || a.syncState === "new") {
    parts.push(
      progress && progress.total > 0
        ? `syncing ${progress.done.toLocaleString("en")} of ${progress.total.toLocaleString("en")}`
        : "syncing…",
    );
  } else {
    if (stats) parts.push(`${stats.messages.toLocaleString("en")} messages`);
    parts.push(`synced ${ago(a.syncedAt)}`);
  }
  return { text: parts.join(" · "), error: false };
}

function AccountsPane({
  accounts,
  onAdd,
  onDisconnect,
}: {
  accounts: Account[];
  onAdd: () => void;
  onDisconnect: (a: Account) => void;
}) {
  const [stats, setStats] = useState<Record<string, AccountStats>>({});
  const [editing, setEditing] = useState<Account | null>(null);
  const progress = useAccountProgress();

  useEffect(() => {
    let live = true;
    for (const a of accounts) {
      call("account_stats", { id: a.id }).then(
        (s) => live && setStats((m) => ({ ...m, [a.id]: s })),
        () => {},
      );
    }
    return () => {
      live = false;
    };
  }, [accounts]);

  return (
    <Pane title="Accounts" lead="Every account lands in the same inbox. The chip in the title bar shows which one you're in.">
      <div className="flex flex-col gap-7">
        {accounts.length > 0 && (
          <ul aria-label="Accounts" className="flex flex-col rounded-panel border border-line bg-raised">
            {accounts.map((a, i) => {
              const line = syncLine(a, stats[a.id], progress[a.id]);
              return (
                <li
                  key={a.id}
                  className={cn(
                    "group flex h-[60px] shrink-0 items-center gap-3 pr-3 pl-4 hover:bg-hover",
                    i < accounts.length - 1 && "border-b border-line",
                  )}
                >
                  <AccountAvatar account={a} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-center gap-2">
                      <span className="text-ui font-medium text-ink">{a.name}</span>
                      <AccountTag account={a} />
                    </div>
                    <span className={cn("truncate text-meta", line.error ? "text-danger" : "text-ink-faint")}>{line.text}</span>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`${a.name} options`}
                      className="flex size-7 shrink-0 items-center justify-center rounded-row text-ink-soft outline-none hover:bg-white/[0.08] hover:text-ink focus-visible:outline-2 focus-visible:outline-accent data-[state=open]:bg-white/[0.08] data-[state=open]:text-ink"
                    >
                      <Icon name="more" strokeWidth={2} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-[220px]">
                      {a.position !== 0 && (
                        <DropdownMenuItem
                          onSelect={() => void call("account_make_default", { id: a.id }).then(() => toast(`${a.name} is now the default`))}
                        >
                          Make default
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setEditing(a)}>Rename and colour</DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          void call("account_resync", { id: a.id }).then(
                            () => toast(`Syncing ${a.name} again from Gmail`),
                            (e) => toast(`Couldn't sync. ${(e as { message?: string }).message ?? ""}`),
                          )
                        }
                      >
                        Sync again from Gmail
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="danger" className="data-[highlighted]:bg-danger/10 data-[highlighted]:text-danger" onSelect={() => onDisconnect(a)}>
                        <Icon name="unlink" />
                        Disconnect {a.name}…
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onAdd}>
            + Add Gmail account
          </Button>
          <div className="flex-1" />
          <span className="text-meta text-ink-faint">Signed in through your client · Comet desktop</span>
        </div>
        <AddressesSection />
      </div>
      {editing && <RenameDialog account={editing} accounts={accounts} onClose={() => setEditing(null)} />}
    </Pane>
  );
}

function RenameDialog({ account, accounts, onClose }: { account: Account; accounts: Account[]; onClose: () => void }) {
  const [name, setName] = useState(account.name);
  const [color, setColor] = useState(account.color);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      if (name.trim() !== account.name) await call("account_rename", { id: account.id, name });
      if (color !== account.color) await call("account_set_color", { id: account.id, color });
      onClose();
    } catch (e) {
      setError((e as { message?: string }).message ?? String(e));
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="w-[400px] gap-4">
        <DialogTitle className="text-ui font-medium text-ink">Rename {account.id}</DialogTitle>
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-meta text-ink-faint">Name</span>
            <input
              autoFocus
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              className="h-8 flex-1 rounded-control border border-line bg-panel px-2.5 text-ui text-ink outline-none focus:border-accent focus:shadow-[0_0_0_3px_rgb(94_106_210_/_18%)]"
            />
          </label>
          <div className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-meta text-ink-faint">Colour</span>
            <ColorPicker value={color} onChange={setColor} taken={accounts.filter((o) => o.id !== account.id).map((o) => o.color)} />
          </div>
          {error && <p className="text-meta text-danger">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <TextButton onClick={onClose}>Cancel</TextButton>
            <Button type="submit" disabled={!name.trim()}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GeneralPane() {
  const [client, setClient] = useState<ClientStatus | null>(null);
  const [changing, setChanging] = useState(false);
  const [notices, setNotices] = useState<{ sendLater: boolean; remind: boolean } | null>(null);
  const [alerts, setAlerts] = useState<{ people: boolean; badge: boolean }>({ people: true, badge: true });

  useEffect(() => {
    call("oauth_client_status").then(setClient, () => {});
    Promise.all([call("setting_get", { key: "notify.people" }), call("setting_get", { key: "notify.badge" })]).then(
      ([p, b]) => setAlerts({ people: p !== "false", badge: b !== "false" }),
      () => {},
    );
    Promise.all([call("setting_get", { key: "notice.sendLater" }), call("setting_get", { key: "notice.remind" })]).then(
      ([s, r]) => setNotices({ sendLater: s !== "dismissed", remind: r !== "dismissed" }),
      () => setNotices({ sendLater: true, remind: true }),
    );
  }, []);

  const setAlert = (key: "people" | "badge", on: boolean) => {
    setAlerts((a) => ({ ...a, [key]: on }));
    // The badge redraws on the next mail change; a sync makes one now.
    void call("setting_set", { key: `notify.${key}`, value: on ? "true" : "false" }).then(() => call("sync_now"));
  };

  const setNotice = (key: "sendLater" | "remind", on: boolean) => {
    setNotices((n) => (n ? { ...n, [key]: on } : n));
    void call("setting_set", { key: `notice.${key}`, value: on ? "" : "dismissed" });
  };

  return (
    <Pane title="General" lead="How Comet signs in to Google and what it tells you along the way.">
      <div className="flex flex-col gap-7">
        <section className="flex flex-col gap-2">
          <h2 className="text-meta font-medium text-ink-faint">Google sign-in client</h2>
          <div className="flex flex-col gap-4 rounded-panel border border-line bg-raised px-4 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-mono text-meta text-ink-2">{client?.clientIdHint ?? "No client yet"}</span>
                <span className="text-meta text-ink-faint">The ID and secret stay in your macOS Keychain.</span>
              </div>
              {!changing && (
                <Button variant="secondary" size="sm" onClick={() => setChanging(true)}>
                  Change client
                </Button>
              )}
            </div>
            {changing && (
              <div className="border-t border-line pt-4">
                <ClientForm
                  submitLabel="Save client"
                  onSaved={() => {
                    setChanging(false);
                    call("oauth_client_status").then(setClient, () => {});
                    toast("Saved. Accounts you add from now on use the new client.");
                  }}
                />
              </div>
            )}
          </div>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-meta font-medium text-ink-faint">Notifications</h2>
          <div className="flex flex-col rounded-panel border border-line bg-raised">
            <ToggleRow
              label="New mail from people"
              detail="A notification for each new conversation. Stacks, receipts and robots stay quiet."
              checked={alerts.people}
              onChange={(on) => setAlert("people", on)}
            />
            <ToggleRow
              label="Unread count on the Dock icon"
              detail="Counts unread conversations from people in the inbox."
              checked={alerts.badge}
              onChange={(on) => setAlert("badge", on)}
              last
            />
          </div>
          <p className="px-0.5 text-meta text-ink-faint">Closing the window keeps Comet syncing in the background. ⌘Q quits.</p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-meta font-medium text-ink-faint">Runs on this Mac</h2>
          <div className="flex flex-col rounded-panel border border-line bg-raised">
            <ToggleRow
              label="Explain Send later before scheduling"
              detail="Scheduled mail waits on this Mac and goes out while Comet is open."
              checked={notices?.sendLater ?? true}
              onChange={(on) => setNotice("sendLater", on)}
            />
            <ToggleRow
              label="Explain Remind me before snoozing"
              detail="Reminders are kept on this Mac. Gmail on your phone won't know about them."
              checked={notices?.remind ?? true}
              onChange={(on) => setNotice("remind", on)}
              last
            />
          </div>
        </section>
      </div>
    </Pane>
  );
}

function ToggleRow({
  label,
  detail,
  checked,
  onChange,
  last,
}: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  last?: boolean;
}) {
  return (
    <label className={cn("flex items-center gap-3 px-4 py-3", !last && "border-b border-line")}>
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-ui text-ink-2">{label}</span>
        <span className="text-meta text-ink-faint">{detail}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

/** The crash-report switch, with its own divider, only in builds that can report. */
function CrashReportsSection() {
  return (
    <div className="border-t border-line pt-4 empty:hidden">
      <CrashReportsRow />
    </div>
  );
}

function AboutPane() {
  const [version, setVersion] = useState("0.1.0");
  useEffect(() => {
    if (!inTauri) return;
    import("@tauri-apps/api/app").then((m) => m.getVersion()).then(setVersion, () => {});
  }, []);
  return (
    <Pane title="About Comet" lead="A keyboard-first Mac mail client that puts people first.">
      <div className="flex flex-col gap-4 rounded-panel border border-line bg-raised px-4 py-4 text-ui text-ink-2">
        <div className="flex items-center justify-between">
          <span>Version</span>
          <span className="font-mono text-meta text-ink-soft">{version}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Licence</span>
          <span className="text-meta text-ink-soft">AGPL-3.0, open source</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Your data</span>
          <span className="text-meta text-ink-soft">Only between this Mac, Gmail and the AI provider you pick</span>
        </div>
        <div className="border-t border-line pt-4">
          <DiagnosticsRow />
        </div>
        <CrashReportsSection />
        <div className="flex gap-2 border-t border-line pt-4">
          <Button variant="secondary" size="sm" onClick={() => void openUrl("https://github.com/kugie-app/comet")}>
            Source code ↗
          </Button>
        </div>
      </div>
    </Pane>
  );
}
