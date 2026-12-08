import { cn } from "@comet/ui";
import type { Account } from "../../lib/types";

/** The account's colour token. Accounts pick one of the three Paper account colours. */
export const accountColor = (color: number) => `var(--color-account-${((color - 1) % 3) + 1})`;

/** "⌃1" for the first account, up to ⌃9. */
export const shortcutOf = (a: Pick<Account, "position">) => (a.position < 9 ? `⌃${a.position + 1}` : null);

export function AccountAvatar({ account, size = 28, className }: { account: Pick<Account, "name" | "color">; size?: 18 | 28 | 36; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
        size === 18 && "size-[18px] text-[9px] leading-[10px]",
        size === 28 && "size-7 text-meta leading-[14px]",
        size === 36 && "size-9 text-[14px] leading-4",
        className,
      )}
      style={{ background: accountColor(account.color) }}
    >
      {account.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** "312 MB", "4.1 GB", "860 KB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** The small grey tag after an account's name: "Default · ⌃1" or "⌃2". */
export function AccountTag({ account }: { account: Account }) {
  const key = shortcutOf(account);
  const label = account.position === 0 ? (key ? `Default · ${key}` : "Default") : key;
  if (!label) return null;
  return (
    <span className="flex h-[18px] items-center rounded-key bg-white/[0.06] px-1.5 text-key leading-3 font-medium text-ink-soft">
      {label}
    </span>
  );
}

/** Colour swatches. Colours already used by other accounts are dimmed but still allowed. */
export function ColorPicker({
  value,
  onChange,
  taken,
  dimTaken = true,
}: {
  value: number;
  onChange: (c: number) => void;
  taken: number[];
  /** Dims colours other accounts already use. Onboarding shows all three at full strength. */
  dimTaken?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Colour" className="flex items-center gap-2">
      {[1, 2, 3].map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={`Colour ${c}`}
          onClick={() => onChange(c)}
          className={cn(
            "size-4 shrink-0 rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            dimTaken && value !== c && taken.includes(c) && "opacity-35 hover:opacity-70",
          )}
          style={{
            background: accountColor(c),
            boxShadow: value === c ? "0 0 0 2px var(--color-floating), 0 0 0 3.5px var(--color-ink-soft)" : undefined,
          }}
        />
      ))}
    </div>
  );
}
