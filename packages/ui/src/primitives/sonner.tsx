import type * as React from "react";
import { Toaster as Sonner, toast } from "sonner";

// Paper: Component/Toast — a floating pill at the bottom centre with an inline Undo action.
export function Toaster(props: React.ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      theme="dark"
      position="bottom-center"
      gap={8}
      offset={24}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex items-center gap-3 rounded-pill border border-line-strong bg-floating py-2 pr-2 pl-3.5 text-ui tracking-ui text-ink-2 shadow-floating",
          title: "text-ui text-ink-2",
          description: "text-meta text-ink-faint",
          actionButton:
            "flex items-center gap-1.5 rounded-pill bg-white/[0.06] px-2 py-0.5 text-meta font-medium text-ink hover:bg-white/10",
          cancelButton: "rounded-pill px-2 py-0.5 text-meta text-ink-soft hover:text-ink-2",
          icon: "hidden",
        },
      }}
      {...props}
    />
  );
}

export { toast };
