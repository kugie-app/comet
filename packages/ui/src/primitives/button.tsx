import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/cn";

// Paper: Component/Button · primary | secondary | ghost | danger
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium text-ui tracking-ui transition-colors duration-100 outline-none focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "rounded-pill bg-light-pill text-on-light hover:bg-white",
        secondary:
          "rounded-pill border border-line-strong bg-white/[0.02] text-ink-2 hover:bg-white/[0.05] hover:text-ink",
        ghost: "rounded-row text-ink-soft hover:bg-hover hover:text-ink-2",
        danger: "rounded-pill border border-danger/25 bg-danger/10 text-danger hover:bg-danger/15",
      },
      size: {
        default: "h-8 px-3.5 leading-[14px]",
        sm: "h-7 px-2.5 leading-[14px]",
        icon: "size-7 rounded-pill border border-line-strong",
      },
    },
    compoundVariants: [{ variant: "ghost", size: "default", class: "h-8 px-2.5" }],
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : (props.type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
