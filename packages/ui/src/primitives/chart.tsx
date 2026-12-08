import type * as React from "react";
import { cn } from "../lib/cn";

// shadcn-style chart shell for Recharts. Series colours come from config and are exposed as
// --color-<key> CSS variables so Recharts marks can use fill="var(--color-<key>)".
export type ChartConfig = Record<string, { label: string; color: string }>;

export function ChartContainer({
  config,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"div"> & { config: ChartConfig }) {
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(config)) vars[`--color-${key}`] = value.color;
  return (
    <div
      data-slot="chart"
      className={cn(
        "relative w-full text-meta text-ink-faint [&_.recharts-cartesian-grid_line]:stroke-white/[0.07] [&_.recharts-surface]:outline-none",
        className,
      )}
      style={{ ...vars, ...style }}
      {...props}
    >
      {children}
    </div>
  );
}

export function ChartLegend({ config, className }: { config: ChartConfig; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4", className)}>
      {Object.entries(config).map(([key, { label, color }]) => (
        <div key={key} className="flex items-center gap-1.5 text-meta text-ink-soft">
          <span className="size-2 rounded-[2px]" style={{ background: color }} />
          {label}
        </div>
      ))}
    </div>
  );
}
