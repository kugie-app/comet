import type * as React from "react";
import { cn } from "../lib/cn";

// Paper: Component/Kbd — 20px keycap, 0.5px strong hairline.
export function Kbd({ className, size = "md", ...props }: React.ComponentProps<"kbd"> & { size?: "md" | "sm" }) {
  return (
    <kbd
      className={cn(
        "inline-flex min-w-5 shrink-0 items-center justify-center rounded-key border-[0.5px] border-line-strong bg-white/[0.05] px-[5px] font-sans text-key leading-3 font-medium text-ink-soft",
        size === "md" ? "h-5" : "h-[18px]",
        className,
      )}
      {...props}
    />
  );
}
