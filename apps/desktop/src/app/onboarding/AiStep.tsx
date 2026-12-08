import { Button, cn, Input } from "@comet/ui";
import { useEffect, useState } from "react";
import { call } from "../../lib/ipc";
import type { AiProvider, AiSettings, SortReport, ThreadKind } from "../../lib/types";

const STACK_NAMES: Record<ThreadKind, string> = {
  person: "conversations",
  newsletters: "Newsletters",
  notifications: "Notifications",
  receipts: "Receipts",
  social: "Social",
  updates: "Updates",
};

const CATEGORY_NAMES: Record<string, string> = {
  promotions: "Promotions",
  updates: "Updates",
  social: "Social",
  forums: "Forums",
  personal: "Primary",
};

/** "6 people Gmail filed as Promotions", "11 from Updates". */
export function moveDetail(m: SortReport["moves"][number]): string {
  const from = m.fromCategory ? CATEGORY_NAMES[m.fromCategory] : null;
  if (m.to === "person") {
    const who = `${m.count} ${m.count === 1 ? "person" : "people"}`;
    return from ? `${who} Gmail filed as ${from}` : who;
  }
  const what = `${m.count} ${m.count === 1 ? "email" : "emails"}`;
  return from ? `${m.count} from ${from}` : what;
}

/** Paper: Onboarding 4/4. An optional key; once it works, a first sort shows what AI changes. */
export function AiStep({ onDone }: { onDone: () => void }) {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [key, setKey] = useState("");
  const [phase, setPhase] = useState<"idle" | "trying" | "works" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SortReport | null>(null);

  useEffect(() => {
    call("ai_settings").then((s) => {
      setAi(s);
      if (s.keyHint) setPhase("works");
    }, () => {});
  }, []);

  const setProvider = async (provider: AiProvider) => {
    setAi(await call("ai_update", { patch: { provider } }));
    setPhase("idle");
  };

  const tryKey = async () => {
    if (!key.trim() || phase === "trying" || phase === "works") return;
    setPhase("trying");
    setError(null);
    try {
      setAi(await call("ai_set_key", { key }));
      setKey("");
      setPhase("works");
      setReport(await call("ai_sort_now").catch(() => ({ sorted: 0, moves: [] })));
    } catch (e) {
      setError((e as { message?: string }).message ?? String(e));
      setPhase("error");
    }
  };

  const skip = async () => {
    if (ai?.enabled) await call("ai_update", { patch: { enabled: false } }).catch(() => {});
    onDone();
  };

  if (!ai) return null;
  const moves = (report?.moves ?? []).slice(0, 3);

  return (
    <form
      className="flex flex-col gap-[18px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (phase === "works") onDone();
        else void tryKey();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-meta font-medium text-ink-soft">Provider</span>
        <div role="radiogroup" aria-label="Provider" className="flex gap-0.5 rounded-control border border-line bg-white/[0.03] p-0.5">
          {(
            [
              ["openrouter", "OpenRouter", true],
              ["custom", "Custom", false],
            ] as const
          ).map(([value, label, recommended]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={ai.provider === value}
              onClick={() => void setProvider(value)}
              className={cn(
                "flex h-7 flex-1 items-center justify-center gap-1.5 rounded-row text-meta font-medium outline-none focus-visible:outline-2 focus-visible:outline-accent",
                ai.provider === value ? "bg-white/[0.08] text-ink" : "text-ink-soft hover:text-ink-2",
              )}
            >
              {label}
              {recommended && <span className="text-key font-medium text-success">Recommended</span>}
            </button>
          ))}
        </div>
      </div>
      {ai.provider === "custom" && (
        <label className="flex flex-col gap-1.5">
          <span className="text-meta font-medium text-ink-soft">Base URL</span>
          <Input
            defaultValue={ai.baseUrl}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
            className="font-mono"
            onBlur={(e) => void call("ai_update", { patch: { baseUrl: e.target.value } }).then(setAi, (err) => setError(err.message))}
          />
        </label>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-meta font-medium text-ink-soft">API key</span>
        {phase === "works" && !key ? (
          <span className="flex h-row items-center rounded-control border border-line bg-white/[0.02] px-3 font-mono text-meta text-ink-2">{ai.keyHint}</span>
        ) : (
          <Input
            type="password"
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              if (phase !== "trying") setPhase("idle");
            }}
            onBlur={() => void tryKey()}
            onKeyDown={(e) => {
              // The submit button stays disabled until the key works, which blocks implicit submit.
              if (e.key === "Enter") {
                e.preventDefault();
                void tryKey();
              }
            }}
            aria-label="API key"
            placeholder={ai.provider === "openrouter" ? "sk-or-v1-…" : "sk-…"}
            aria-invalid={phase === "error"}
            spellCheck={false}
            autoComplete="off"
            className="font-mono"
          />
        )}
        {phase === "works" ? (
          <span className="flex items-center gap-1.5 text-meta text-success">
            <span className="size-1.5 rounded-full bg-success" />
            Key works · model {ai.model.split("/").pop()}
          </span>
        ) : phase === "trying" ? (
          <span className="text-meta text-ink-faint">Trying the key…</span>
        ) : phase === "error" ? (
          <span role="alert" className="text-meta text-danger">
            {error}
          </span>
        ) : (
          <span className="text-meta text-ink-faint">
            {ai.provider === "openrouter" ? "Make one at openrouter.ai/keys, then press Return." : "Paste a key for your endpoint, then press Return."}
          </span>
        )}
      </label>

      {phase === "works" && (
        <div className="flex flex-col gap-2 rounded-control border border-line bg-white/[0.02] px-3 py-2.5 text-meta">
          <span className="font-medium text-ink-soft">
            {report === null
              ? "Sorting the mail Gmail's categories were unsure about…"
              : report.sorted === 0
                ? "Nothing unsure to sort yet. New mail gets sorted as it lands."
                : `Tried on ${report.sorted} ${report.sorted === 1 ? "email" : "emails"} Gmail's categories were unsure about`}
          </span>
          {moves.map((m) => (
            <span key={`${m.to}-${m.fromCategory}`} className="flex gap-3">
              <span className="w-[140px] shrink-0 text-ink-faint">Moved to {STACK_NAMES[m.to]}</span>
              <span className="text-ink-2">{moveDetail(m)}</span>
            </span>
          ))}
        </div>
      )}

      <p className="text-meta leading-[18px] text-ink-faint">
        The key stays in your Keychain. Only sender, subject and a short preview go to your provider, straight from this Mac.
      </p>
      <div className="flex items-center gap-2.5 pt-1">
        <Button type="submit" disabled={phase !== "works"}>
          Open my inbox
        </Button>
        <div className="flex-1" />
        <button type="button" onClick={() => void skip()} className="text-meta font-medium text-ink-soft outline-none hover:text-ink-2 focus-visible:underline">
          Skip, use Gmail categories
        </button>
      </div>
    </form>
  );
}
