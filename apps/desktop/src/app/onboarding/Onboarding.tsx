import { Button, ChecklistStep, Kbd, Stepper } from "@comet/ui";
import { AiStep } from "./AiStep";
import { type ReactNode, useEffect, useState } from "react";
import { call, inTauri } from "../../lib/ipc";
import type { Account, ClientStatus } from "../../lib/types";
import { ConnectingSheet } from "../accounts/AddAccount";
import { ClientForm, looksLikeClientId } from "../accounts/ClientForm";
import { AccountAvatar, AccountTag, ColorPicker } from "../accounts/common";
import { useConnect } from "../accounts/useConnect";
import { useAccountProgress, useAccounts } from "../data";
import { useKeys } from "../keys";

/** The welcome screen, then the numbered steps. */
export const STEPS = ["welcome", "client", "accounts", "ai"] as const;
export type Step = (typeof STEPS)[number];

/** Fixture mode only: `?onboard=client` opens a step directly, for screenshots. */
function initialStep(): Step {
  if (inTauri) return "welcome";
  const s = new URLSearchParams(window.location.search).get("onboard");
  return (STEPS as readonly string[]).includes(s ?? "") ? (s as Step) : "welcome";
}

/**
 * Paper: 06 Onboarding. First launch: welcome, bring your own Google client, then add accounts.
 * Calls onDone once at least one account is connected and the user continues.
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>(initialStep);
  const [client, setClient] = useState<ClientStatus | null>(null);
  const { accounts } = useAccounts();
  const connect = useConnect(() => setStep("accounts"));
  const [typed, setTyped] = useState(false);

  useEffect(() => {
    call("oauth_client_status").then(setClient, () => {});
  }, [step]);

  // Once Gmail is connected, setup is done: the AI step is optional, and quitting there must not
  // bring the welcome screen back on the next launch.
  const connected = (accounts?.length ?? 0) > 0;
  useEffect(() => {
    if (connected) void call("setting_set", { key: "onboarding.done", value: "true" }).catch(() => {});
  }, [connected]);

  const n = STEPS.indexOf(step) + 1;
  const finish = async () => {
    await call("setting_set", { key: "onboarding.done", value: "true" }).catch(() => {});
    onDone();
  };
  const sheetOpen = connect.state.phase === "waiting" || connect.state.phase === "error";

  return (
    <div className="flex h-full flex-col bg-panel">
      <div data-tauri-drag-region className="flex h-[52px] shrink-0 items-center px-[18px]">
        {!inTauri && (
          <div aria-hidden className="flex items-center gap-2">
            <span className="size-3 rounded-full bg-[#ff5f57]" />
            <span className="size-3 rounded-full bg-[#febc2e]" />
            <span className="size-3 rounded-full bg-[#28c840]" />
          </div>
        )}
      </div>
      {step === "welcome" ? (
        <Welcome onStart={() => setStep(client?.configured && (accounts?.length ?? 0) > 0 ? "accounts" : "client")} />
      ) : step === "client" ? (
        <TwoColumn
          step={n}
          title="Connect Gmail with your own Google client"
          lead="Comet talks to Gmail directly from this Mac. You create the OAuth client, so no Kugie server ever sees your mail or your tokens. It takes about five minutes."
          left={<ClientSteps configured={!!client?.configured} typed={typed} />}
          right={
            client?.configured ? (
              <SavedClient
                hint={client.clientIdHint}
                onConnect={() => void connect.start()}
                onChange={() => setClient({ configured: false, clientIdHint: null })}
              />
            ) : (
              <ClientForm
                submitLabel="Connect Gmail"
                onClientIdChange={(v) => setTyped(looksLikeClientId(v))}
                onSaved={() => {
                  call("oauth_client_status").then(setClient, () => {});
                  void connect.start();
                }}
              />
            )
          }
        />
      ) : step === "ai" ? (
        <TwoColumn
          step={n}
          title="Sort the noise with AI"
          lead="Optional, but recommended. Comet starts from Gmail's own categories. With a key, it also sorts receipts from newsletters and spots the people Gmail files as promotions."
          right={<AiStep onDone={() => void finish()} />}
        />
      ) : (
        <TwoColumn
          step={n}
          title="Add your other accounts"
          lead="Everything lands in one inbox. Give each account a name and a colour; the chip in the title bar uses them to show which account you're in as you move through mail."
          tight
          right={
            <AccountsStep
              accounts={accounts ?? []}
              onAdd={() => void connect.start()}
              onBack={() => setStep("client")}
              onContinue={() => setStep("ai")}
            />
          }
        />
      )}
      <ConnectingSheet
        open={sheetOpen}
        state={connect.state}
        clientIdHint={client?.clientIdHint ?? null}
        onRetry={() => void connect.start()}
        onClose={() => (connect.state.phase === "waiting" ? connect.cancel() : connect.reset())}
      />
    </div>
  );
}

function CometMark() {
  // Paper: the app icon at 112px (07 App icon).
  return (
    <svg width="112" height="112" viewBox="0 0 1024 1024" aria-hidden="true" className="shrink-0">
      <rect x="100" y="100" width="824" height="824" rx="185" fill="#141518" />
      <rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="#FFFFFF1F" strokeWidth="2" />
      <path d="M226 226 L 618 566 L 566 618 Z" fill="#5E6AD229" />
      <path d="M320 296 L 628 576 L 576 628 Z" fill="#6C78DE42" />
      <path d="M430 396 L 640 590 L 590 640 Z" fill="#8A94EE73" />
      <circle cx="640" cy="640" r="200" fill="#5E6AD20F" />
      <circle cx="640" cy="640" r="164" fill="#5E6AD214" />
      <circle cx="640" cy="640" r="132" fill="#6C78DE1F" />
      <circle cx="640" cy="640" r="108" fill="#8A94EE2E" />
      <circle cx="640" cy="640" r="86" fill="#DFE2FB" />
      <circle cx="628" cy="626" r="58" fill="#FFFFFF" />
    </svg>
  );
}

const SETUP: [string, string][] = [
  ["Your own Google sign-in client", "3 min"],
  ["Your Gmail accounts", "1 min"],
];

function Welcome({ onStart }: { onStart: () => void }) {
  useKeys({ enter: onStart });
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-10 overflow-y-auto pt-[72px]">
      <div className="flex w-[520px] flex-col items-center gap-5">
        <CometMark />
        <div className="flex flex-col items-center gap-2.5 text-center">
          <h1 className="text-[40px] leading-[44px] font-medium tracking-display text-ink">Mail from people, first.</h1>
          <p className="text-body tracking-[-0.011em] text-ink-soft">
            Comet puts conversations with people on top and gathers newsletters, notifications and receipts into stacks you clear in
            one key.
          </p>
        </div>
      </div>
      <div className="flex w-[440px] flex-col rounded-panel border border-line bg-raised p-2">
        <div className="px-3 pt-2 pb-1.5 text-meta font-medium text-ink-faint">Setup takes about 5 minutes</div>
        <ol>
          {SETUP.map(([label, time], i) => (
            <li key={label} className="flex h-11 items-center gap-3 px-3">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong font-mono text-key leading-3 text-ink-soft">
                {i + 1}
              </span>
              <span className="flex-1 text-ui font-medium text-ink-2">{label}</span>
              <span className="text-meta text-ink-faint">{time}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col items-center gap-4">
        <div className="flex items-center gap-2.5">
          <Button onClick={onStart}>Get started</Button>
          <Kbd>↵</Kbd>
        </div>
        <p className="text-center text-meta text-ink-faint">
          Open source and local. Your mail goes only between your Mac, Gmail and the AI provider you pick.
        </p>
      </div>
    </div>
  );
}

function TwoColumn({
  step,
  title,
  lead,
  left,
  right,
  tight,
}: {
  step: number;
  title: string;
  lead: string;
  left?: ReactNode;
  right: ReactNode;
  /** The accounts card sits closer to its edge (20) than the form card (24). */
  tight?: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 justify-center gap-[72px] overflow-y-auto pt-10 pb-10">
      <div className="flex w-[440px] shrink-0 flex-col gap-6">
        <Stepper step={step} total={STEPS.length} />
        <div className="flex flex-col gap-3">
          <h1 className="text-[32px] leading-[36px] font-medium tracking-display text-ink">{title}</h1>
          <p className="text-body tracking-[-0.011em] text-ink-soft">{lead}</p>
        </div>
        {left}
      </div>
      <div className={`mt-11 flex h-fit shrink-0 flex-col rounded-panel border border-line bg-raised ${tight ? "w-[440px] p-5" : "w-[400px] p-6"}`}>
        {right}
      </div>
    </div>
  );
}

/** The checklist moves along as the client ID is pasted; it can't see Google Cloud itself. */
function ClientSteps({ configured, typed }: { configured: boolean; typed: boolean }) {
  const at = configured ? 5 : typed ? 4 : 1;
  const state = (k: number) => (k < at ? "done" : k === at ? "current" : "todo") as "done" | "current" | "todo";
  return (
    <div className="flex flex-col gap-4">
      <ChecklistStep n={1} state={state(1)} title="Create a Google Cloud project" detail="Any name works. We suggest “Comet”." />
      <ChecklistStep
        n={2}
        state={state(2)}
        title="Enable the Gmail API and create a Desktop OAuth client"
        detail="APIs & Services → Credentials → Create OAuth client ID → Desktop app."
      />
      <ChecklistStep n={3} state={state(3)} title="Add yourself as a test user" detail="OAuth consent screen → Test users → Add each address." />
      <ChecklistStep
        n={4}
        state={state(4)}
        title="Load its JSON file, or paste the ID and secret"
        detail="Then sign in with Google. Comet only asks for Gmail access."
      />
    </div>
  );
}

function SavedClient({ hint, onConnect, onChange }: { hint: string | null; onConnect: () => void; onChange: () => void }) {
  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-1.5">
        <span className="text-meta font-medium text-ink-soft">Client ID</span>
        <span className="flex h-row items-center rounded-control border border-line bg-white/[0.02] px-3 font-mono text-meta text-ink-2">{hint}</span>
        <span className="text-meta text-ink-faint">Saved in your macOS Keychain.</span>
      </div>
      <div className="flex items-center gap-2.5 pt-1">
        <Button onClick={onConnect}>Connect Gmail</Button>
        <div className="flex-1" />
        <button type="button" onClick={onChange} className="text-meta font-medium text-ink-soft hover:text-ink-2">
          Use a different client
        </button>
      </div>
    </div>
  );
}

function AccountsStep({
  accounts,
  onAdd,
  onBack,
  onContinue,
}: {
  accounts: Account[];
  onAdd: () => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const progress = useAccountProgress();
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    for (const a of accounts) {
      call("account_stats", { id: a.id }).then((s) => setCounts((m) => ({ ...m, [a.id]: s.messages })), () => {});
    }
  }, [accounts]);
  return (
    <div className="flex flex-col gap-3">
      {accounts.map((a) => {
        const p = progress[a.id];
        const syncing = a.syncState === "initial" || a.syncState === "new";
        return (
          <div key={a.id} className="flex h-[62px] items-center gap-3 rounded-control border border-line bg-white/[0.02] px-3">
            <AccountAvatar account={a} size={36} />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-2">
                <span className="text-ui font-medium text-ink">{a.name}</span>
                <AccountTag account={a} />
              </div>
              <span className="truncate text-meta text-ink-faint">
                {a.id} ·{" "}
                {syncing
                  ? p
                    ? `syncing ${p.done.toLocaleString("en")} of ${p.total.toLocaleString("en")}`
                    : "syncing…"
                  : a.syncState === "error"
                    ? (a.syncError ?? "sync stopped")
                    : counts[a.id] !== undefined
                      ? `${counts[a.id]!.toLocaleString("en")} messages synced`
                      : "synced"}
              </span>
            </div>
            <ColorPicker
              value={a.color}
              onChange={(color) => void call("account_set_color", { id: a.id, color })}
              taken={accounts.filter((o) => o.id !== a.id).map((o) => o.color)}
              dimTaken={false}
            />
          </div>
        );
      })}
      <button
        type="button"
        onClick={onAdd}
        className="flex h-11 items-center justify-center rounded-control border border-dashed border-line-strong text-ui font-medium text-ink-soft outline-none hover:bg-hover hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        + Add {accounts.length ? "another " : ""}Gmail account
      </button>
      <p className="text-meta leading-[18px] text-ink-faint">
        Each new address must be a test user on your OAuth client first. Comet reminds you if Google refuses it.
      </p>
      <div className="flex items-center pt-1">
        <Button disabled={accounts.length === 0} onClick={onContinue}>
          Continue
        </Button>
        <div className="flex-1" />
        <button type="button" onClick={onBack} className="text-meta font-medium text-ink-soft hover:text-ink-2">
          Back
        </button>
      </div>
    </div>
  );
}
