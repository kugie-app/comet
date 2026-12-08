import { cn, Dialog, DialogContent, DialogTitle, Kbd } from "@comet/ui";
import type { ReactNode } from "react";

/**
 * Paper: AddAccountSheet. A 480 floating panel with a 44px title row, a body, and a 56px footer.
 * Escape goes through onOpenChange like any dialog.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  footer,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  footer: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className={cn("w-[480px] gap-0 overflow-hidden p-0", className)}>
        <div className="flex h-11 shrink-0 items-center border-b border-line px-4">
          <DialogTitle className="flex-1 text-ui font-medium text-ink">{title}</DialogTitle>
          <Kbd>Esc</Kbd>
        </div>
        {children}
        <div className="flex h-14 shrink-0 items-center gap-2 border-t border-line px-4">{footer}</div>
      </DialogContent>
    </Dialog>
  );
}

/** Text-only footer action, as Paper draws "Cancel" and "Copy link". */
export function TextButton({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "rounded-row px-2.5 py-1.5 text-ui font-medium tracking-ui text-ink-soft outline-none hover:bg-hover hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-accent",
        className,
      )}
      {...props}
    />
  );
}
