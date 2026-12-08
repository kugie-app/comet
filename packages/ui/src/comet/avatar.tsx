import type * as React from "react";
import { cn } from "../lib/cn";

const sizes = {
  14: "size-[14px] rounded-key text-[9px] leading-[10px]",
  18: "size-[18px] rounded-full text-[9px] leading-[10px]",
  22: "size-[22px] rounded-full text-key leading-3",
  24: "size-6 rounded-full text-key leading-3",
  32: "size-8 rounded-full text-meta leading-[14px]",
} as const;

// Paper: Component/Avatar — initials on a muted fill. 14px is the square sender mark in stacks.
export function Avatar({
  initials,
  color = "#3a3d42",
  size = 24,
  className,
  ring,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> & {
  initials: string;
  color?: string;
  size?: keyof typeof sizes;
  ring?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-semibold text-ink",
        sizes[size],
        ring && "border-2 border-sidebar",
        className,
      )}
      style={{ background: color }}
      {...props}
    >
      {initials}
    </span>
  );
}

export function initialsOf(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return (parts[0]!.slice(0, 1) + parts[parts.length - 1]!.slice(0, 1)).toUpperCase();
}

const palette = ["#6b5a7a", "#5a6b7a", "#7a6b5a", "#5a7a6b", "#7a5a62", "#646a7f", "#3a3d42"];

/** Stable muted colour for a sender, so the same person always gets the same avatar. */
export function colorFor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length]!;
}
