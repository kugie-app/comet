import type * as React from "react";
import { Toaster as Sonner, toast } from "sonner";

// Paper: Component/Toast — a floating pill at the bottom centre with an inline Undo action.
export function Toaster(props: React.ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      theme="dark"
      position="bottom-center"
      gap={8}
      // Clear of the footer bar (36px) with 16px of air.
      offset={52}
      // Sonner sizes its stack at 356px; give it room and centre each toast in it.
      style={{ "--width": "560px" } as React.CSSProperties}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "inset-x-0 mx-auto flex w-fit max-w-[min(560px,calc(100vw-48px))] items-center gap-3 rounded-pill border border-line-strong bg-floating py-2 pr-2 pl-3.5 text-ui tracking-ui text-ink-2 shadow-floating",
          // One line: a long message truncates, and the action never wraps or gets squeezed.
          content: "min-w-0 flex-1",
          title: "truncate text-ui text-ink-2",
          description: "text-meta text-ink-faint",
          actionButton:
            "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill bg-white/[0.06] px-2 py-0.5 text-meta font-medium text-ink hover:bg-white/10",
          cancelButton: "shrink-0 whitespace-nowrap rounded-pill px-2 py-0.5 text-meta text-ink-soft hover:text-ink-2",
          icon: "hidden",
        },
      }}
      {...props}
    />
  );
}

export { toast };
