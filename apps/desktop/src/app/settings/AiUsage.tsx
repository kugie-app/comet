import { Button, cn } from "@comet/ui";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { call, listen } from "../../lib/ipc";
import type { Account, AiFeature, UsageReport } from "../../lib/types";
import { accountColor } from "../accounts/common";
import { Card, modelLabel, Segmented, useAi } from "./Ai";

const FEATURES: { key: AiFeature; label: string; color: string; legend: string }[] = [
  { key: "sorting", label: "Sorting", color: "#5E6AD2", legend: "#5E6AD2" },
  { key: "write", label: "Write with AI", color: "#A3A9EF", legend: "#A3A9EF" },
  { key: "summary", label: "Summaries", color: "#4A4F5A", legend: "#6B7180" },
];

/** 784k, 41.2k, 1.23M. */
export function compact(n: number, digits = 1): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) {
    const k = n / 1e3;
    return `${k >= 100 ? Math.round(k) : Number(k.toFixed(digits))}k`;
  }
  return String(Math.round(n));
}

function delta(now: number, before: number): string | null {
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function money(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

/** "$0.042" for small rates, "$1.50" otherwise. */
function rate(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.1) return `$${Number(usd.toPrecision(2))}`;
  return `$${usd.toFixed(2)}`;
}

const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", opts);

/** Paper: 09 AI, Settings › AI usage, and its empty state while AI is off. */
export function AiUsagePane({ accounts, onTurnOn }: { accounts: Account[]; onTurnOn: () => void }) {
  const { ai } = useAi();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [report, setReport] = useState<UsageReport | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => call("ai_usage", { days }).then((r) => live && setReport(r), () => {});
    void load();
    let off: (() => void) | undefined;
    void listen("mail-changed", () => void load()).then((f) => (off = f));
    return () => {
      live = false;
      off?.();
    };
  }, [days]);

  if (!ai || !report) return null;

  if (!ai.enabled && report.tokens === 0) {
    return (
      <div className="flex flex-col gap-5">
        <Header lead="Requests Comet sends to your AI provider show up here." />
        <div className="flex h-[520px] w-[880px] flex-col items-center justify-center gap-4 rounded-panel border border-dashed border-line">
          <EmptyBars />
          <div className="flex flex-col items-center gap-1.5 text-center">
            <h2 className="text-body font-semibold text-ink">AI is off</h2>
            <p className="w-[360px] text-ui text-ink-soft">
              Comet is sorting with Gmail's own categories, and nothing goes to an AI provider. Turn AI on to see what it sorts and what it
              costs here.
            </p>
          </div>
          <div className="flex items-center gap-3 pt-1">
            <Button onClick={onTurnOn}>Turn on AI</Button>
            <Button variant="ghost" onClick={onTurnOn}>
              What gets sent?
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const r = report;
  const kept = r.emails > 0 ? Math.max(0, (r.emails - r.corrections) / r.emails) : null;
  const perM = r.tokens > 0 ? (r.costUsd / r.tokens) * 1e6 : ai.prices.inputPerM;
  const inOut =
    r.tokens >= 1e6
      ? `${(r.inputTokens / 1e6).toFixed(2)}M in · ${(r.outputTokens / 1e6).toFixed(2)}M out`
      : `${compact(r.inputTokens)} in · ${compact(r.outputTokens)} out`;
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? (id || "No account");
  const color = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? accountColor(a.color) : "#6B7180";
  };

  return (
    <div className="flex flex-col gap-5">
      <Header
        lead={`Every request Comet sent to ${modelLabel(r.model)} with your key, counted on this Mac.`}
        range={
          <Segmented
            label="Range"
            value={days}
            options={[
              { value: 7, label: "7 days" },
              { value: 30, label: "30 days" },
              { value: 90, label: "90 days" },
            ]}
            onChange={setDays}
          />
        }
      />
      <Card className="w-[880px] flex-row">
        <Kpi label="Emails sorted" value={r.emails.toLocaleString("en")} delta={delta(r.emails, r.emailsBefore)} good note={`vs the ${days} days before`} />
        <Kpi label="Tokens" value={compact(r.tokens)} delta={delta(r.tokens, r.tokensBefore)} note={inOut} />
        <Kpi label="Estimated cost" value={money(r.costUsd)} note={`at ${rate(perM)} per 1M tokens`} />
        <Kpi
          label="Kept where AI put it"
          value={kept === null ? "—" : `${(kept * 100).toFixed(1)}%`}
          note={`${r.corrections.toLocaleString("en")} ${r.corrections === 1 ? "email" : "emails"} you moved back`}
          last
        />
      </Card>
      <Card className="w-[880px] gap-3 px-[22px] pt-4 pb-3.5">
        <div className="flex items-center gap-4">
          <h2 className="flex-1 text-ui font-medium text-ink">Tokens per day</h2>
          <div className="flex items-center gap-3.5">
            {FEATURES.map((f) => (
              <span key={f.key} className="flex items-center gap-1.5 text-meta text-ink-soft">
                <span className="size-2 rounded-[2px]" style={{ background: f.color }} />
                {f.label}
              </span>
            ))}
          </div>
        </div>
        <DailyChart daily={r.daily} />
      </Card>
      <div className="flex w-[880px] gap-5">
        <Breakdown
          title="By feature"
          rows={FEATURES.map((f) => ({
            key: f.key,
            label: f.label,
            color: f.legend,
            tokens: r.byFeature.find((x) => x.key === f.key)?.tokens ?? 0,
          }))}
        />
        <Breakdown title="By account" rows={r.byAccount.map((a) => ({ key: a.key, label: name(a.key), color: color(a.key), tokens: a.tokens }))} />
      </div>
    </div>
  );
}

function Header({ lead, range }: { lead: string; range?: React.ReactNode }) {
  return (
    <header className="flex w-[880px] items-end gap-4 pb-1">
      <div className="flex flex-1 flex-col gap-1.5">
        <h1 className="text-lead leading-8 font-semibold tracking-title text-ink">AI usage</h1>
        <p className="text-ui text-ink-soft">{lead}</p>
      </div>
      {range}
    </header>
  );
}

function Kpi({ label, value, delta, good, note, last }: { label: string; value: string; delta?: string | null; good?: boolean; note: string; last?: boolean }) {
  return (
    <div className={cn("flex flex-1 basis-0 flex-col gap-1.5 px-5 py-4", !last && "border-r border-line")}>
      <span className="text-meta font-medium text-ink-soft">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="text-[28px] leading-8 font-medium tracking-[-0.02em] text-ink">{value}</span>
        {delta && (
          <span className={cn("text-meta font-medium", good && !delta.startsWith("-") ? "text-success" : "text-ink-faint")}>{delta}</span>
        )}
      </span>
      <span className="text-meta text-ink-faint">{note}</span>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { key: string; label: string; color: string; tokens: number }[] }) {
  const total = rows.reduce((s, r) => s + r.tokens, 0);
  return (
    <Card className="flex-1 basis-0 gap-2.5 px-5 py-4">
      <div className="flex items-baseline gap-2 pb-1">
        <h2 className="flex-1 text-ui font-medium text-ink">{title}</h2>
        <span className="text-meta text-ink-faint">Tokens</span>
      </div>
      <ul aria-label={title} className="flex flex-col gap-2.5">
        {rows.length === 0 && <li className="text-meta text-ink-faint">Nothing yet</li>}
        {rows.map((r) => {
          const share = total > 0 ? r.tokens / total : 0;
          return (
            <li key={r.key} className="flex h-7 shrink-0 items-center gap-3">
              <span className="flex w-[110px] shrink-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-[2px]" style={{ background: r.color }} />
                <span className="truncate text-ui text-ink-2">{r.label}</span>
              </span>
              <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                <span className="h-1.5 rounded-full" style={{ width: `${share * 100}%`, background: r.color }} />
              </span>
              <span className="w-11 shrink-0 text-right text-meta text-ink-2">{compact(r.tokens, 0)}</span>
              <span className="w-8 shrink-0 text-right text-meta text-ink-faint">{Math.round(share * 100)}%</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

type Day = UsageReport["daily"][number];

function DailyChart({ daily }: { daily: Day[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...daily.map((d) => d.sorting + d.write + d.summary));
  const step = niceStep(max / 3);
  const ticks = [0, step, step * 2, step * 3];
  const every = Math.max(1, Math.round(daily.length / 5));
  const xTicks = daily.filter((_, i) => (daily.length - 1 - i) % every === 0).map((d) => d.date);

  return (
    <BarChart
      width={836}
      height={236}
      data={daily}
      margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
      barSize={Math.max(3, Math.floor((784 / Math.max(1, daily.length)) * 0.56))}
      onMouseMove={(s) => setActive(s.activeTooltipIndex == null ? null : Number(s.activeTooltipIndex))}
      onMouseLeave={() => setActive(null)}
      accessibilityLayer
      aria-label="Tokens per day"
    >
      <CartesianGrid vertical={false} strokeDasharray="2 4" stroke="rgb(255 255 255 / 7%)" />
      <YAxis
        width={44}
        ticks={ticks}
        domain={[0, ticks[3]!]}
        tickFormatter={(v: number) => compact(v, 0)}
        axisLine={false}
        tickLine={false}
        tick={{ fill: "var(--color-ink-faint)", fontSize: 11 }}
      />
      <XAxis
        dataKey="date"
        ticks={xTicks}
        tickFormatter={(d: string) => dayLabel(d, { day: "numeric", month: "short" })}
        axisLine={{ stroke: "rgb(255 255 255 / 10%)" }}
        tickLine={false}
        tick={{ fill: "var(--color-ink-faint)", fontSize: 11 }}
      />
      <Tooltip cursor={{ fill: "transparent", stroke: "rgb(255 255 255 / 14%)" }} content={<DayTooltip />} isAnimationActive={false} />
      {FEATURES.map((f, n) => (
        <Bar
          key={f.key}
          dataKey={f.key}
          stackId="tokens"
          fill={f.color}
          radius={n === FEATURES.length - 1 ? [1.5, 1.5, 0, 0] : 0}
          isAnimationActive={false}
          shape={(props: { x?: number; y?: number; width?: number; height?: number; index?: number }) => (
            <rect
              x={props.x}
              y={props.y}
              width={props.width}
              height={Math.max(0, (props.height ?? 0) - (n > 0 && (props.height ?? 0) > 2 ? 1.5 : 0))}
              fill={f.color}
              fillOpacity={active === props.index ? 1 : 0.55}
              rx={n === FEATURES.length - 1 ? 1.5 : 0}
            />
          )}
        />
      ))}
    </BarChart>
  );
}

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

function DayTooltip({ active, payload }: { active?: boolean; payload?: { payload: Day }[] }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  const total = d.sorting + d.write + d.summary;
  return (
    <div className="flex w-[168px] flex-col gap-1.5 rounded-control border border-line-strong bg-floating px-3 py-2.5 text-meta shadow-[0_8px_24px_rgb(0_0_0_/_40%)]">
      <span className="font-medium text-ink">{dayLabel(d.date, { weekday: "short", day: "numeric", month: "short" })}</span>
      {FEATURES.map((f) => (
        <span key={f.key} className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-[2px]" style={{ background: f.color }} />
          <span className="flex-1 text-ink-soft">{f.label}</span>
          <span className="text-ink-2">{compact(d[f.key])}</span>
        </span>
      ))}
      <span className="flex items-center gap-1.5 border-t border-line pt-1.5">
        <span className="flex-1 text-ink-soft">Total</span>
        <span className="font-medium text-ink">{compact(total)}</span>
      </span>
    </div>
  );
}

function EmptyBars() {
  const heights = [24, 30, 20, 37, 12, 9, 33, 41, 26];
  return (
    <svg width="180" height="56" viewBox="0 0 180 56" aria-hidden="true">
      {heights.map((h, i) => (
        <rect key={i} x={10 + i * 18} y={50 - h} width="10" height={h} rx="1" fill={i === 7 ? "#5E6AD2" : "rgb(255 255 255 / 8%)"} fillOpacity={i === 7 ? 0.6 : 1} />
      ))}
      <line x1="4" y1="50.5" x2="176" y2="50.5" stroke="rgb(255 255 255 / 10%)" />
    </svg>
  );
}
