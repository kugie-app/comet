import { Icon } from "../icons";
import { cn } from "../lib/cn";

// Paper: Component/Stepper — "Step 2 of 4".
export function Stepper({ step, total, className }: { step: number; total: number; className?: string }) {
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      {Array.from({ length: total }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length decoration
          key={i}
          className={cn(
            "h-1 w-5 shrink-0 rounded-[2px]",
            i + 1 < step ? "bg-ink-soft" : i + 1 === step ? "bg-ink" : "bg-white/[0.12]",
          )}
        />
      ))}
      <span className="pl-1.5 text-meta text-ink-faint">
        Step {step} of {total}
      </span>
    </div>
  );
}

// Paper: Component/ChecklistStep · done | current | todo
export function ChecklistStep({
  n,
  state,
  title,
  detail,
}: {
  n: number;
  state: "done" | "current" | "todo";
  title: string;
  detail: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      {state === "done" ? (
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success/[0.14]">
          <Icon name="check" size={10} strokeWidth={1.6} className="text-success" />
        </span>
      ) : (
        <span
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] text-key leading-3 font-semibold",
            state === "current" ? "border-ink-2 text-ink" : "border-line-strong text-ink-faint",
          )}
        >
          {n}
        </span>
      )}
      <div className="flex flex-col gap-0.5">
        <span
          className={cn(
            "text-ui font-medium tracking-ui",
            state === "done" ? "text-ink-soft" : state === "current" ? "text-ink" : "text-ink-soft",
          )}
        >
          {title}
        </span>
        <span className={cn("text-meta", state === "current" ? "text-ink-soft" : "text-ink-faint")}>{detail}</span>
      </div>
    </div>
  );
}
