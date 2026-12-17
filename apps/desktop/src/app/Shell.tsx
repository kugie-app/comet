import type { StackKind } from "@comet/ui";
import { stackMeta, toast } from "@comet/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, inTauri, listen } from "../lib/ipc";
import type { Account, Draft, OutboxFailed, OutboxSent, Thread, ThreadRef } from "../lib/types";
import { undo } from "./actions";
import { CheatSheet } from "./CheatSheet";
import { CommandMenu } from "./CommandMenu";
import { CrashReportsQuestion } from "./CrashReports";
import { type Command, RegisterCommands, type ScreenCommands } from "./commands";
import { groupInbox, STACK_ORDER, useAccounts, useSyncProgress, useThreads } from "./data";
import { Footer, type Hint } from "./Footer";
import { InboxScreen } from "./InboxScreen";
import { useKeys } from "./keys";
import { useRemind } from "./Remind";
import { SearchView } from "./SearchView";
import { StackScreen } from "./StackScreen";
import { ComposerDialog } from "./compose/Composer";
import { emptyDraft, mailtoDraft } from "./compose/draft";
import { openUrl, setMailtoHandler } from "../lib/open";
import { ThreadScreen } from "./ThreadScreen";
import { TitleBar } from "./TitleBar";
import { AccountAvatar } from "./accounts/common";
import { AccountMenu } from "./accounts/AccountMenu";
import { AddAccountDialog } from "./accounts/AddAccount";
import { DisconnectDialog } from "./accounts/Disconnect";
import { Settings, type SettingsSection } from "./settings/Settings";

export type ListRoute = { name: "inbox" } | { name: "stack"; kind: StackKind } | { name: "search"; query: string };
export type Route = ListRoute | { name: "thread"; ref: ThreadRef; list: ThreadRef[]; back: ListRoute };

const INBOX_HINTS: Hint[] = [
  { keys: ["J", "K"], label: "move" },
  { keys: ["E"], label: "archive" },
  { keys: ["⇧E"], label: "archive stack" },
  { keys: ["S"], label: "star" },
];

const STACK_HINTS: Hint[] = [
  { keys: ["J", "K"], label: "move" },
  { keys: ["E"], label: "archive" },
  { keys: ["⇧E"], label: "archive all" },
  { keys: ["U"], label: "unsubscribe sender" },
];

/** Fixture mode only: `?stack=<kind>`, `?search=<query>` or `?thread=<account>/<id>` opens a screen on load, for screenshots. */
function initialRoute(): Route {
  if (inTauri) return { name: "inbox" };
  const q = new URLSearchParams(window.location.search);
  const thread = q.get("thread");
  if (thread) {
    const [account, id] = thread.split("/") as [string, string];
    return { name: "thread", ref: { account, id }, list: [], back: { name: "inbox" } };
  }
  const search = q.get("search");
  if (search) return { name: "search", query: search };
  const kind = q.get("stack");
  return kind ? { name: "stack", kind: kind as StackKind } : { name: "inbox" };
}

const THREAD_HINTS: Hint[] = [
  { keys: ["R", "F"], label: "reply · forward" },
  { keys: ["E"], label: "archive" },
  { keys: ["I"], label: "load images" },
  { keys: ["Esc"], label: "back to inbox" },
];

/** Fixture mode only: `?compose=demo` opens the composer as Paper shows it. */
function fixtureDraft(): Draft | null {
  if (inTauri || new URLSearchParams(window.location.search).get("compose") !== "demo") return null;
  return {
    ...emptyDraft("you@kugie.app"),
    to: [{ name: "Rani Kusuma", email: "rani@kusuma.example" }],
    subject: "Comet beta: want to try it this week?",
    html: "<p>Hi Rani,</p><p>We just opened the Comet beta. It's the mail client I mentioned on Thursday: people first, everything else in stacks, and it runs entirely on your Mac.</p><p>If you have 10 minutes this week, I'd love to watch you set it up</p>",
    draftId: "d-demo",
  };
}

const refOf = (t: Thread): ThreadRef => ({ account: t.accountId, id: t.id });

/** Fixture mode only: `?settings=<section>`, `?add=wait`, `?chipmenu=1` and `?disconnect=<id>` open those screens. */
const fixture = (k: string) => (inTauri ? null : new URLSearchParams(window.location.search).get(k));
function initialSettings(): SettingsSection | null {
  if (fixture("disconnect")) return "accounts";
  return (fixture("settings") as SettingsSection | null) ?? null;
}

const SEARCH_HINTS: Hint[] = [
  { keys: ["J", "K"], label: "move" },
  { keys: ["↵"], label: "open" },
  { keys: ["Esc"], label: "back to inbox" },
];

export function Shell() {
  const { accounts } = useAccounts();
  const [tab, setTab] = useState<"inbox" | "starred">("inbox");
  const [route, setRoute] = useState<Route>(initialRoute);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const { threads } = useThreads(tab, pinnedId);
  const progress = useSyncProgress();
  const [cached, setCached] = useState<number | null>(null);
  const [following, setFollowing] = useState<string | null>(null);

  useEffect(() => {
    call("cache_stats").then((s) => setCached(s.messages), () => {});
  }, [threads]);

  useEffect(() => {
    const on = () => void call("sync_now").catch(() => {});
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);

  const threadAccount = route.name === "thread" ? route.ref.account : null;
  useEffect(() => {
    if (threadAccount) setFollowing(threadAccount);
  }, [threadAccount]);

  const pinned = accounts?.find((a) => a.id === pinnedId) ?? null;
  // The avatar shows the account in view: the pinned one, else the one the selection is in.
  const shownAccount = pinned ?? accounts?.find((a) => a.id === following) ?? accounts?.[0] ?? null;

  const [composing, setComposing] = useState<Draft | null>(fixtureDraft);
  const compose = useCallback((d: Draft) => setComposing({ ...d }), []);

  useEffect(() => {
    const offs = [
      listen<OutboxSent>("outbox-sent", (e) =>
        toast(e.late ? `Sent late: ${e.summary}. It was due while Comet was closed.` : "Sent"),
      ),
      listen<{ version: string }>("update-ready", (e) =>
        toast(`Comet ${e.version} is ready`, {
          duration: Infinity,
          action: { label: "Restart", onClick: () => void call("app_restart") },
        }),
      ),
      listen<OutboxFailed>("outbox-failed", (e) => {
        const draft = e.draft ? (JSON.parse(e.draft) as Draft) : null;
        toast(`Couldn't send. ${e.error}`, {
          duration: Infinity,
          action: draft ? { label: "Open", onClick: () => compose(draft) } : undefined,
        });
      }),
    ];
    return () => offs.forEach((p) => void p.then((f) => f()));
  }, [compose]);

  // ⌘K reads what the current screen registered.
  const screen = useRef<ScreenCommands>({ context: null, commands: [] });
  const register = useCallback((c: ScreenCommands) => {
    screen.current = c;
  }, []);
  // Fixture mode only: `?menu=<query>` opens ⌘K with a query, for screenshots.
  const fixtureMenu = inTauri ? null : new URLSearchParams(window.location.search).get("menu");
  const [menu, setMenu] = useState(fixtureMenu !== null);
  const [sheet, setSheet] = useState(false);
  const [settings, setSettings] = useState<SettingsSection | null>(initialSettings);
  const [chipMenu, setChipMenu] = useState(fixture("chipmenu") !== null);
  const [adding, setAdding] = useState<{ loginHint: string | null } | null>(fixture("add") ? { loginHint: null } : null);
  const [disconnecting, setDisconnecting] = useState<Account | null>(null);
  const fixtureDisconnect = fixture("disconnect");
  useEffect(() => {
    if (fixtureDisconnect && accounts) setDisconnecting(accounts.find((a) => a.id === fixtureDisconnect) ?? null);
  }, [fixtureDisconnect, accounts]);
  // An account that is gone can't stay pinned or followed.
  useEffect(() => {
    if (!accounts) return;
    if (pinnedId && !accounts.some((a) => a.id === pinnedId)) setPinnedId(null);
    if (following && !accounts.some((a) => a.id === following)) setFollowing(null);
  }, [accounts, pinnedId, following]);
  // Reminding an open conversation takes you back to the list it came from.
  const remind = useRemind(() => setRoute((r) => (r.name === "thread" ? r.back : r)));

  // Fixture mode only: `?toast=<text>` shows a toast with Undo, for screenshots.
  const fixtureToast = fixture("toast");
  useEffect(() => {
    if (fixtureToast) toast(fixtureToast, { duration: Infinity, action: { label: "Undo  Z", onClick: () => {} } });
  }, [fixtureToast]);

  useEffect(() => {
    const off = listen<{ count: number; late: boolean }>("reminders-returned", (e) =>
      toast(`${e.count === 1 ? "A conversation is" : `${e.count} conversations are`} back in your inbox${e.late ? ", a little late: Comet was closed" : ""}`),
    );
    return () => void off.then((f) => f());
  }, []);

  const goInbox = () => {
    setTab("inbox");
    setRoute({ name: "inbox" });
  };
  const goStarred = () => {
    setTab("starred");
    setRoute({ name: "inbox" });
  };
  const composeAccount = pinnedId ?? following ?? accounts?.[0]?.id;
  const newMessage = () => {
    if (composeAccount) compose(emptyDraft(composeAccount));
  };
  // A mailto: link anywhere in Comet opens the composer, from the account in view.
  useEffect(
    () =>
      setMailtoHandler((url) => {
        if (composeAccount) compose(mailtoDraft(url, composeAccount));
      }),
    [composeAccount, compose],
  );
  // Links in a message's HTML are opened by the Rust side (see `main_window` in lib.rs): it hands
  // mailto: back here, and says when the browser couldn't be reached.
  useEffect(() => {
    const offs = [
      listen<string>("open-mailto", (url) => void openUrl(url)),
      listen("link-open-failed", () => toast("Couldn't open the link in your browser")),
    ];
    return () => offs.forEach((p) => void p.then((off) => off()));
  }, []);

  const globalKeys: Record<string, () => void> = {
    z: () => void undo(),
    "mod+k": () => setMenu(true),
    "/": () => openSearch(),
    "?": () => setSheet(true),
    "g i": goInbox,
    "g s": goStarred,
    c: newMessage,
    "ctrl+0": () => setPinnedId(null),
    "mod+,": () => setSettings("general"),
    // Back, as in a browser: thread → its list → inbox.
    "mod+[": () => {
      // Not while writing: ⌘[ there belongs to the text.
      const el = document.activeElement as HTMLElement | null;
      if (el?.isContentEditable || el?.tagName === "INPUT" || el?.tagName === "TEXTAREA") return;
      if (route.name !== "inbox") back();
      else if (tab === "starred") goInbox();
    },
  };
  for (const a of accounts ?? []) {
    if (a.position < 9) globalKeys[`ctrl+${a.position + 1}`] = () => setPinnedId(a.id);
  }
  useKeys(globalKeys, settings === null);

  const openThread = useCallback(
    (ref: ThreadRef, list: ThreadRef[]) =>
      setRoute((r) => ({ name: "thread", ref, list, back: r.name === "thread" ? r.back : r })),
    [],
  );
  // Coming back to a list puts the cursor on the conversation or stack you left from.
  const [returnKey, setReturnKey] = useState<string | null>(null);
  const back = useCallback(
    () =>
      setRoute((r) => {
        if (r.name === "thread") {
          setReturnKey(`${r.ref.account}/${r.ref.id}`);
          return r.back;
        }
        if (r.name === "stack") setReturnKey(`stack/${r.kind}`);
        else setReturnKey(null);
        return { name: "inbox" };
      }),
    [],
  );
  const accountName = (id: string) => accounts?.find((a) => a.id === id)?.name ?? id;

  // Search lives in the title bar: the nav icons turn into a field, results fill the column.
  // `searchText` is what is typed; null means the field is closed (unless results are showing).
  const [searchText, setSearchText] = useState<string | null>(null);
  const searchQuery = route.name === "search" ? route.query : null;
  const openSearch = () => setSearchText(searchQuery ?? "");
  const runSearch = useCallback((text: string) => {
    const query = text.trim();
    if (!query) return;
    setReturnKey(null);
    setRoute((r) => (r.name === "search" && r.query === query ? r : { name: "search", query }));
  }, []);
  useEffect(() => {
    if (searchText === null) return;
    const t = setTimeout(() => runSearch(searchText), 250);
    return () => clearTimeout(t);
  }, [searchText, runSearch]);
  // Leaving the results (to a conversation or the inbox) closes the field.
  useEffect(() => {
    if (route.name !== "search") setSearchText(null);
  }, [route.name]);
  const fromSearch = route.name === "search" || (route.name === "thread" && route.back.name === "search");

  const grouped = useMemo(() => (threads ? groupInbox(threads) : { people: [], stacks: [] }), [threads]);
  const ready = threads !== null && accounts !== null;

  // ⌘K: the screen's commands, then what works anywhere.
  const menuCommands = (): Command[] => {
    const own = screen.current.commands;
    const always: Command[] = [
      { id: "compose", group: "Actions", label: "New message", icon: "compose", shortcut: "C", run: newMessage },
      { id: "go-inbox", group: "Go to", label: "Inbox", icon: "inbox", shortcut: "G I", run: goInbox },
      { id: "go-starred", group: "Go to", label: "Starred", icon: "star", shortcut: "G S", run: goStarred },
      ...STACK_ORDER.filter((k) => grouped.stacks.some((s) => s.kind === k)).map(
        (k): Command => ({
          id: `go-${k}`,
          group: "Go to",
          label: `${stackMeta[k].label} stack`,
          icon: stackMeta[k].icon,
          run: () => setRoute({ name: "stack", kind: k }),
        }),
      ),
      { id: "shortcuts", group: "Go to", label: "Keyboard shortcuts", icon: "keyboard", shortcut: "?", run: () => setSheet(true) },
      { id: "settings", group: "Go to", label: "Settings", icon: "settings", shortcut: "⌘,", run: () => setSettings("general") },
      { id: "settings-ai", group: "Go to", label: "AI settings", icon: "ai", run: () => setSettings("ai") },
      { id: "settings-usage", group: "Go to", label: "AI usage", icon: "bars", run: () => setSettings("usage") },
      { id: "acc-add", group: "Accounts", label: "Add Gmail account", icon: "plus", run: () => setAdding({ loginHint: null }) },
      { id: "acc-manage", group: "Accounts", label: "Manage accounts", icon: "user", run: () => setSettings("accounts") },
      { id: "acc-all", group: "Accounts", label: "Show all accounts", icon: "inbox", shortcut: "⌃0", run: () => setPinnedId(null) },
      ...(accounts ?? []).map(
        (a): Command => ({
          id: `acc-${a.id}`,
          group: "Accounts",
          label: `Only ${a.name} (${a.id})`,
          icon: "mail",
          shortcut: a.position < 9 ? `⌃${a.position + 1}` : undefined,
          run: () => setPinnedId(a.id),
        }),
      ),
    ];
    return [...own, ...always];
  };
  const listCrumb = (r: ListRoute) =>
    r.name === "stack" ? stackMeta[r.kind].label : r.name === "search" ? "Search" : tab === "starred" ? "Starred" : "Inbox";

  const accountDialogs = (
    <>
      {adding && accounts && (
        <AddAccountDialog open accounts={accounts} loginHint={adding.loginHint} onOpenChange={(o) => !o && setAdding(null)} />
      )}
      <DisconnectDialog
        account={disconnecting}
        onClose={() => setDisconnecting(null)}
        onAddBack={(email) => setAdding({ loginHint: email })}
      />
    </>
  );

  if (settings) {
    return (
      <div className="flex h-full flex-col bg-panel">
        <Settings
          section={settings}
          onSection={setSettings}
          onBack={() => setSettings(null)}
          accounts={accounts ?? []}
          onAddAccount={() => setAdding({ loginHint: null })}
          onDisconnect={setDisconnecting}
        />
        {accountDialogs}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-panel">
      <TitleBar
        active={fromSearch ? "search" : tab}
        onTab={(t) => {
          if (t === "search") return openSearch();
          setTab(t);
          setRoute({ name: "inbox" });
        }}
        search={
          searchText !== null || route.name === "search"
            ? {
                value: searchText ?? searchQuery ?? "",
                onChange: setSearchText,
                onDone: () => searchText !== null && runSearch(searchText),
                onClose: () => {
                  setSearchText(null);
                  if (route.name === "search") back();
                },
              }
            : null
        }
        account={
          <AccountMenu
            chip={
              <button
                type="button"
                aria-label={shownAccount ? `Account: ${shownAccount.name}` : "Accounts"}
                className="rounded-full outline-none ring-1 ring-white/10 ring-offset-2 ring-offset-panel hover:ring-white/25 focus-visible:ring-accent data-[state=open]:ring-white/35"
              >
                {shownAccount ? (
                  <AccountAvatar account={shownAccount} size={28} />
                ) : (
                  <span className="flex size-7 items-center justify-center rounded-full bg-white/10" />
                )}
              </button>
            }
            accounts={accounts ?? []}
            pinnedId={pinnedId}
            onPin={setPinnedId}
            onAdd={() => setAdding({ loginHint: null })}
            onManage={() => setSettings("accounts")}
            open={chipMenu}
            onOpenChange={setChipMenu}
          />
        }
      />
      <RegisterCommands.Provider value={register}>
      {!ready ? (
        <div className="flex-1" />
      ) : route.name === "thread" ? (
        <ThreadScreen
          threadRef={route.ref}
          list={route.list}
          crumb={listCrumb(route.back)}
          accountName={accountName}
          onNavigate={(ref, list) => setRoute((r) => (r.name === "thread" ? { ...r, ref, list: list ?? r.list } : r))}
          onBack={back}
          accounts={accounts}
          onCompose={compose}
          onRemind={(r) => {
            void remind.start(r);
          }}
        />
      ) : route.name === "search" ? (
        <SearchView
          query={route.query}
          returnKey={returnKey}
          onOpenThread={openThread}
          onBack={back}
          onRemind={(r) => void remind.start(r)}
        />
      ) : route.name === "stack" ? (
        <StackScreen
          kind={route.kind}
          threads={threads}
          onBack={back}
          onFollow={setFollowing}
          onOpenThread={openThread}
          returnKey={returnKey}
          onRemind={(r) => void remind.start(r)}
        />
      ) : (
        <InboxScreen
          threads={threads}
          accounts={accounts}
          starred={tab === "starred"}
          pinned={!!pinned}
          onOpenStack={(kind) => setRoute({ name: "stack", kind })}
          onFollow={setFollowing}
          onOpenThread={openThread}
          returnKey={returnKey}
          onRemind={(r) => void remind.start(r)}
        />
      )}
      </RegisterCommands.Provider>
      <CommandMenu
        open={menu}
        initialQuery={fixtureMenu ?? ""}
        onOpenChange={setMenu}
        context={menu ? screen.current.context : null}
        commands={menu ? menuCommands() : []}
        onOpenThread={(t, list) => openThread(refOf(t), list.map(refOf))}
        onSearch={(query) => {
          setReturnKey(null);
          setRoute({ name: "search", query });
        }}
      />
      <CheatSheet open={sheet} onOpenChange={setSheet} />
      {accountDialogs}
      {remind.element}
      <CrashReportsQuestion />
      {composing && accounts && (
        <ComposerDialog
          key={composing.draftId ?? JSON.stringify(composing).length}
          initial={composing}
          accounts={accounts}
          onClose={() => setComposing(null)}
          reopen={compose}
        />
      )}
      <Footer
        hints={route.name === "thread" ? THREAD_HINTS : route.name === "stack" ? STACK_HINTS : route.name === "search" ? SEARCH_HINTS : INBOX_HINTS} cached={cached}
        progress={progress}
        syncedAt={Math.max(0, ...(accounts ?? []).map((a) => a.syncedAt ?? 0)) || null}
      />
    </div>
  );
}

