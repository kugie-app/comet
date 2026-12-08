import { Button, Icon, Kbd } from "@comet/ui";
import { useEffect, useRef, useState } from "react";
import { call } from "../../lib/ipc";
import { openUrl } from "../../lib/open";
import type { Account, ClientStatus } from "../../lib/types";
import { useAccountProgress } from "../data";
import { AccountAvatar, ColorPicker, shortcutOf } from "./common";
import { Sheet, TextButton } from "./Sheet";
import { type ConnectState, listeningOn, useConnect } from "./useConnect";

/** First colour no other account uses, or the account's own when all are taken. */
export function freeColor(account: Account, others: Account[]): number {
  const taken = new Set(others.filter((o) => o.id !== account.id).map((o) => o.color));
  if (!taken.has(account.color)) return account.color;
  return [1, 2, 3].find((c) => !taken.has(c)) ?? account.color;
}

/**
 * Paper: Add account 2 (waiting) and 3 (connected). Opening it starts sign-in right away; the
 * chip menu, Settings › Accounts and "Add it back" all open it.
 */
export function AddAccountDialog({
  open,
  onOpenChange,
  accounts,
  loginHint,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: Account[];
  loginHint?: string | null;
}) {
  const { state, start, cancel, reset } = useConnect();
  const [client, setClient] = useState<ClientStatus | null>(null);

  // Sign in once per opening: an effect that runs twice must not open Google twice.
  const started = useRef(false);
  useEffect(() => {
    if (!open) {
      started.current = false;
      return;
    }
    if (started.current) return;
    started.current = true;
    call("oauth_client_status").then(setClient, () => {});
    void start(loginHint);
  }, [open, loginHint, start]);

  // Sign-in was cancelled (in the browser or by Cancel): nothing left to show.
  const previous = useRef(state.phase);
  useEffect(() => {
    if (open && state.phase === "idle" && previous.current === "waiting") onOpenChange(false);
    previous.current = state.phase;
  }, [open, state.phase, onOpenChange]);

  const close = () => {
    if (state.phase === "waiting") cancel();
    else reset();
    onOpenChange(false);
  };

  if (state.phase === "connected") {
    return (
      <Connected
        key={state.account.id}
        open={open}
        account={state.account}
        accounts={accounts}
        onDone={() => {
          reset();
          onOpenChange(false);
        }}
        onAnother={() => void start(null)}
      />
    );
  }

  return (
    <ConnectingSheet
      open={open && (state.phase === "waiting" || state.phase === "error")}
      state={state}
      clientIdHint={client?.clientIdHint ?? null}
      onRetry={() => void start(loginHint)}
      onClose={close}
    />
  );
}

/** Paper: AddAccountSheet · waiting, and its error state. Shown while Google is open in the browser. */
export function ConnectingSheet({
  open,
  state,
  clientIdHint,
  onRetry,
  onClose,
}: {
  open: boolean;
  state: ConnectState;
  clientIdHint: string | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const url = state.phase === "waiting" ? state.url : null;
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Add a Gmail account"
      footer={
        state.phase === "error" ? (
          <>
            <Button variant="secondary" onClick={onRetry}>
              Try again
            </Button>
            <div className="flex-1" />
            <TextButton onClick={onClose}>Close</TextButton>
          </>
        ) : (
          <>
            <Button variant="secondary" disabled={!url} onClick={() => url && void openUrl(url)}>
              Open Google again
            </Button>
            <TextButton disabled={!url} onClick={() => url && void navigator.clipboard?.writeText(url)}>
              Copy link
            </TextButton>
            <div className="flex-1" />
            <TextButton onClick={onClose}>Cancel</TextButton>
          </>
        )
      }
    >
      {state.phase === "error" ? (
        <div className="flex flex-col items-center gap-3.5 px-8 pt-row pb-7 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-danger/[0.12] text-danger">
            <Icon name="warning" size={18} />
          </span>
          <div className="text-title font-semibold tracking-title text-ink">Google didn't connect</div>
          <p role="alert" className="w-[380px] text-ui text-ink-soft">
            {state.message}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center gap-3.5 px-8 pt-row pb-7">
            <span className="flex size-11 items-center justify-center rounded-full bg-accent/[0.12]">
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="animate-spin [animation-duration:1.1s]">
                <circle cx="10" cy="10" r="7.5" fill="none" stroke="rgb(255 255 255 / 12%)" strokeWidth="2" />
                <path d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5" fill="none" stroke="#8A94EE" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </span>
            <div className="flex flex-col items-center gap-1.5">
              <div className="text-title font-semibold tracking-title text-ink">Finish in your browser</div>
              <p className="w-[380px] text-center text-ui text-ink-soft">
                Comet opened Google in your default browser. Pick the account, allow Gmail access, then come back here.
              </p>
            </div>
          </div>
          <dl className="mx-4 flex flex-col gap-2 rounded-control border border-line bg-raised px-3.5 py-3 text-meta">
            <Detail label="Sign-in client" mono value={clientIdHint ?? "…"} />
            <Detail label="Listening on" mono value={listeningOn(url) ?? "…"} />
            <Detail label="Access" value="Read, send and organise mail" />
          </dl>
          <p className="px-[18px] pt-3 pb-4 text-meta text-ink-faint">
            Google refuses the account if it isn't a test user on your sign-in client. Add it in Google Cloud › Audience first.
          </p>
        </>
      )}
    </Sheet>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <dt className="w-[88px] shrink-0 text-ink-faint">{label}</dt>
      <dd className={mono ? "font-mono text-ink-2" : "text-ink-2"}>{value}</dd>
    </div>
  );
}

function Connected({
  open,
  account,
  accounts,
  onDone,
  onAnother,
}: {
  open: boolean;
  account: Account;
  accounts: Account[];
  onDone: () => void;
  onAnother: () => void;
}) {
  const others = accounts.filter((a) => a.id !== account.id);
  const [name, setName] = useState(account.name);
  const [color, setColor] = useState(() => freeColor(account, others));
  const progress = useAccountProgress()[account.id];
  const input = useRef<HTMLInputElement>(null);
  const position = accounts.find((a) => a.id === account.id)?.position ?? account.position;
  const key = shortcutOf({ position });

  useEffect(() => {
    if (color !== account.color) void call("account_set_color", { id: account.id, color }).catch(() => {});
  }, [account, color]);

  useEffect(() => {
    input.current?.select();
  }, []);

  const save = async () => {
    const n = name.trim();
    if (n && n !== account.name) await call("account_rename", { id: account.id, name: n }).catch(() => {});
  };
  const finish = async () => {
    await save();
    onDone();
  };
  const another = async () => {
    await save();
    onAnother();
  };

  const takenBy = others.filter((o) => o.color !== color).map((o) => o.name);
  const takenNote =
    takenBy.length === 0
      ? null
      : `${[...new Set(takenBy)].join(" and ")} already ${takenBy.length === 1 ? "uses" : "use"} the other ${takenBy.length === 1 ? "one" : "two"}`;

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && void finish()}
      title="Account added"
      footer={
        <>
          <TextButton onClick={() => void another()}>Add another</TextButton>
          <div className="flex-1" />
          <Button onClick={() => void finish()}>Done</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 px-5 pt-6 pb-5">
        <div className="flex items-center gap-3">
          <AccountAvatar account={{ name: name || account.name, color }} size={36} />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="truncate text-body leading-[22px] font-semibold tracking-[-0.011em] text-ink">
              {account.id} is connected
            </div>
            <div className="text-meta text-ink-soft">Its mail joins the same inbox. Name it so the chip can tell you where you are.</div>
          </div>
          <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-success/[0.16] text-success">
            <Icon name="check" size={12} strokeWidth={1.6} />
          </span>
        </div>
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void finish();
          }}
        >
          <label className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-meta text-ink-faint">Name</span>
            <input
              ref={input}
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              className="h-8 flex-1 rounded-control border border-line bg-panel px-2.5 text-ui text-ink outline-none focus:border-accent focus:shadow-[0_0_0_3px_rgb(94_106_210_/_18%)]"
            />
          </label>
          <div className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-meta text-ink-faint">Colour</span>
            <ColorPicker value={color} onChange={setColor} taken={others.map((o) => o.color)} />
            {takenNote && <span className="text-meta text-ink-faint">{takenNote}</span>}
          </div>
          {key && (
            <div className="flex items-center gap-3">
              <span className="w-[72px] shrink-0 text-meta text-ink-faint">Shortcut</span>
              <Kbd className="text-ink-2">{key}</Kbd>
              <span className="text-meta text-ink-faint">Pins the chip to this account</span>
            </div>
          )}
        </form>
        <SyncCard done={progress?.done ?? 0} total={progress?.total ?? 0} ready={account.syncState === "ready" && !progress} />
      </div>
    </Sheet>
  );
}

function SyncCard({ done, total, ready }: { done: number; total: number; ready: boolean }) {
  const finished = ready || (total > 0 && done >= total);
  return (
    <div className="flex flex-col gap-2 rounded-control border border-line bg-raised px-3.5 py-3 text-meta">
      <div className="flex items-center">
        <span className="flex-1 text-ink-2">
          {finished
            ? "All synced"
            : total > 0
              ? `Syncing ${done.toLocaleString("en")} of ${total.toLocaleString("en")} messages`
              : "Starting to sync…"}
        </span>
        <span className="text-ink-faint">Newest first</span>
      </div>
      <div
        role="progressbar"
        aria-label="Sync progress"
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={finished ? total || 1 : done}
        className="flex h-1 shrink-0 overflow-hidden rounded-full bg-white/[0.06]"
      >
        <div
          className="h-1 rounded-full bg-accent transition-[width] duration-500"
          style={{ width: `${finished ? 100 : total ? Math.max(3, (done / total) * 100) : 3}%` }}
        />
      </div>
      <span className="text-ink-faint">You can close this. Mail shows up in the inbox as it lands.</span>
    </div>
  );
}
