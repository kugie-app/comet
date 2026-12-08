import type * as React from "react";
import { cn } from "../lib/cn";

// Paper: Component/Input · filled | focused
export function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-row w-full min-w-0 rounded-control border border-line bg-white/[0.02] px-3 text-meta text-ink-2 outline-none transition-[border-color,box-shadow] select-text",
        "placeholder:text-ink-faint",
        "focus-visible:border-white/20 focus-visible:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-accent/35 focus-visible:outline-offset-1",
        "aria-invalid:border-danger/60 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed as children
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-meta font-medium text-ink-soft">{label}</span>
      {children}
      {error ? (
        <span className="text-meta text-danger">{error}</span>
      ) : hint ? (
        <span className="text-meta text-ink-faint">{hint}</span>
      ) : null}
    </label>
  );
}
