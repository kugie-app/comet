import { Button, cn, Input, Switch } from "@comet/ui";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { call, listen } from "../../lib/ipc";
import type { AiPatch, AiSettings } from "../../lib/types";

/** "typesafe/jev-1.13" → "Jev 1.13". */
export function modelLabel(model: string): string {
  const name = model.split("/").pop() ?? model;
  const words = name.replace(/[-_]+(\d)/, " $1").replace(/[-_]+/g, " ");
  return words.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export const providerName = (s: Pick<AiSettings, "provider" | "baseUrl">) => {
  if (s.provider === "openrouter") return "OpenRouter";
  try {
    return new URL(s.baseUrl).host || "your provider";
  } catch {
    return "your provider";
  }
};

const errorText = (e: unknown) => (e as { message?: string }).message ?? String(e);

/** AI settings, kept fresh across panes. */
export function useAi() {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const reload = useCallback(() => call("ai_settings").then(setAi, () => {}), []);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    let off: (() => void) | undefined;
    void listen("mail-changed", () => void reload()).then((f) => (off = f));
    return () => off?.();
  }, [reload]);
  const update = useCallback(async (patch: AiPatch) => {
    setAi((a) => (a ? { ...a, ...patch } : a));
    try {
      setAi(await call("ai_update", { patch }));
    } catch (e) {
      void reload();
      throw e;
    }
  }, [reload]);
  return { ai, setAi, update, reload };
}

/** Paper: 09 AI, Settings › AI (on) and its off state. */
export function AiPane({ onUsage }: { onUsage: () => void }) {
  const { ai, setAi, update } = useAi();
  const [error, setError] = useState<string | null>(null);
  if (!ai) return null;
  const hasKey = !!ai.keyHint;
  const dim = hasKey && !ai.enabled;
  const save = (patch: AiPatch) => update(patch).then(() => setError(null), (e) => setError(errorText(e)));

  return (
    <>
      <header className="flex w-[640px] flex-col gap-1.5">
        <h1 className="text-lead leading-8 font-semibold tracking-title text-ink">AI</h1>
        <p className="text-ui text-ink-soft">Comet works without AI. With a key, it sorts mail from people out of Gmail's tabs and helps you write.</p>
      </header>
      <div className="flex w-[640px] flex-col gap-6">
        <Card>
          <Row
            label="Use AI"
            detail={
              !hasKey
                ? "Add an API key below to turn it on."
                : ai.enabled
                  ? "Sorting, Write with AI and summaries. Off means Gmail categories only."
                  : "Off. Comet sorts with Gmail's categories, and nothing goes to an AI provider."
            }
            last
          >
            <Switch checked={ai.enabled} disabled={!hasKey} onCheckedChange={(on) => void save({ enabled: on })} aria-label="Use AI" />
          </Row>
        </Card>

        <Section title="Provider" dim={dim}>
          <Card>
            <Row
              label="Provider"
              detail={ai.provider === "openrouter" ? `${modelLabel(ai.model)} sorts, ${modelLabel(ai.chatModel)} writes. Recommended.` : "Any OpenAI-compatible endpoint."}
            >
              <Segmented
                label="Provider"
                value={ai.provider}
                options={[
                  { value: "openrouter", label: "OpenRouter" },
                  { value: "custom", label: "Custom" },
                ]}
                onChange={(provider) => void save({ provider })}
              />
            </Row>
            {ai.provider === "custom" && (
              <Row label="Base URL" detail="Comet calls /chat/completions, and /alpha/decisions for decision models.">
                <LazyInput
                  label="Base URL"
                  value={ai.baseUrl}
                  placeholder="https://api.example.com/v1"
                  className="w-[260px]"
                  onCommit={(baseUrl) => void save({ baseUrl })}
                />
              </Row>
            )}
            <Row label="Sorting model" detail="Picks a stack for each email">
              <LazyInput label="Sorting model" value={ai.model} className="w-[220px] text-right" onCommit={(model) => void save({ model })} />
            </Row>
            <Row label="Writing model" detail="Drafts, rewrites and summaries">
              <LazyInput
                label="Writing model"
                value={ai.chatModel}
                className="w-[220px] text-right"
                onCommit={(chatModel) => void save({ chatModel })}
              />
            </Row>
            <KeyRow ai={ai} onSaved={setAi} />
          </Card>
          {error && (
            <p role="alert" className="px-0.5 text-meta text-danger">
              {error}
            </p>
          )}
        </Section>

        <Section title="What AI does" dim={dim || !hasKey}>
          <Card>
            <Row label="Sort mail from people" detail="Pulls conversations out of Promotions and Updates">
              <Switch checked={ai.sorting} onCheckedChange={(on) => void save({ sorting: on })} aria-label="Sort mail from people" />
            </Row>
            <Row label="Write with AI" detail="Drafts and rewrites in the composer, ⌘J">
              <Switch checked={ai.write} onCheckedChange={(on) => void save({ write: on })} aria-label="Write with AI" />
            </Row>
            <Row label="Summarise long threads" detail="A two-line summary above threads with 6+ messages" last>
              <Switch checked={ai.summaries} onCheckedChange={(on) => void save({ summaries: on })} aria-label="Summarise long threads" />
            </Row>
          </Card>
        </Section>

        <div className="flex items-center gap-3 px-0.5 text-meta">
          {dim ? (
            <>
              <span className="flex-1 text-ink-faint">Your key stays in the Keychain so you can turn AI back on in one click.</span>
              <LinkButton onClick={() => void call("ai_remove_key").then(setAi)}>Remove key</LinkButton>
            </>
          ) : (
            <>
              <span className="flex-1 text-ink-faint">
                Sorting sends only sender, subject and a short preview to {providerName(ai)}, straight from this Mac.
              </span>
              <LinkButton onClick={onUsage}>See AI usage →</LinkButton>
            </>
          )}
        </div>
      </div>
    </>
  );
}

function KeyRow({ ai, onSaved }: { ai: AiSettings; onSaved: (s: AiSettings) => void }) {
  const [editing, setEditing] = useState(!ai.keyHint);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setEditing(!ai.keyHint), [ai.keyHint]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await call("ai_set_key", { key }));
      setKey("");
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const status = ai.keyError ? (
    <span className="flex items-center gap-1.5 text-danger">
      <span className="size-1.5 rounded-full bg-danger" />
      {ai.keyError}
    </span>
  ) : (
    <span className="flex items-center gap-1.5">
      <span className="size-1.5 rounded-full bg-success" />
      Works · stored in your Keychain
    </span>
  );

  if (!editing && ai.keyHint) {
    return (
      <Row label="API key" detail={status} last>
        <span className="flex h-7 items-center rounded-control border border-line px-2.5 font-mono text-meta text-ink-2">{ai.keyHint}</span>
        <Button variant="secondary" size="sm" className="rounded-control" onClick={() => setEditing(true)}>
          Replace
        </Button>
      </Row>
    );
  }
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <form
        className="flex items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <span className="flex flex-1 flex-col gap-0.5">
          <span className="text-ui text-ink-2">API key</span>
          <span className="text-meta text-ink-faint">
            {ai.provider === "openrouter" ? "Make one at openrouter.ai/keys. Comet tries it before keeping it." : "Comet tries it before keeping it."}
          </span>
        </span>
        <Input
          type="password"
          aria-label="API key"
          aria-invalid={!!error}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={ai.provider === "openrouter" ? "sk-or-v1-…" : "sk-…"}
          spellCheck={false}
          autoComplete="off"
          className="h-7! w-[220px] font-mono"
        />
        <Button type="submit" size="sm" disabled={busy || !key.trim()}>
          {busy ? "Trying…" : "Save key"}
        </Button>
        {ai.keyHint && (
          <LinkButton onClick={() => setEditing(false)} type="button">
            Cancel
          </LinkButton>
        )}
      </form>
      {error && (
        <p role="alert" className="text-meta text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

// ---- small pieces, shared with the usage pane ------------------------------------------------

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col rounded-panel border border-line bg-raised", className)}>{children}</div>;
}

function Section({ title, dim, children }: { title: string; dim?: boolean; children: ReactNode }) {
  return (
    <section className={cn("flex flex-col gap-2 transition-opacity", dim && "pointer-events-none opacity-40")} aria-disabled={dim || undefined}>
      <h2 className="px-0.5 text-meta font-medium text-ink-faint">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, detail, last, children }: { label: string; detail?: ReactNode; last?: boolean; children: ReactNode }) {
  return (
    <div className={cn("flex min-h-[56px] items-center gap-3 px-4 py-2.5", !last && "border-b border-line")}>
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-ui font-medium text-ink">{label}</span>
        {detail && <span className="text-meta text-ink-faint">{detail}</span>}
      </span>
      {children}
    </div>
  );
}

function LinkButton({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn("text-meta font-medium text-ink-2 outline-none hover:text-ink focus-visible:underline", className)}
      {...props}
    />
  );
}

/** Paper's two- and three-way toggles: provider, and the usage range. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-0.5 rounded-control border border-line bg-white/[0.04] p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-6 items-center rounded-row px-2.5 text-meta font-medium outline-none focus-visible:outline-2 focus-visible:outline-accent",
            o.value === value ? "bg-white/[0.08] text-ink" : "text-ink-soft hover:text-ink-2",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A text field that saves on Enter or when it loses focus. */
function LazyInput({
  label,
  value,
  placeholder,
  className,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  className?: string;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft.trim() !== value) onCommit(draft.trim());
  };
  return (
    <Input
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      className={cn("h-7! font-mono", className)}
    />
  );
}
