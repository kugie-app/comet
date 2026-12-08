import { AccountChip, SearchTrigger, ViewTab } from "@comet/ui";
import type { ChipAccount } from "@comet/ui";
import type { ReactNode } from "react";
import { inTauri } from "../lib/ipc";

/**
 * Paper: TitleBar (52px, sidebar fill). The native traffic lights sit at x 18; the chip ends
 * 16px before the tabs, and the "Inbox" label lines up with the body column (--col-left).
 */
export function TitleBar({
  accounts,
  current,
  pinned,
  onChip,
  chipSlot,
  tab,
  inboxCount,
  onTab,
  onSearch,
}: {
  accounts: ChipAccount[];
  current: ChipAccount | null;
  pinned: ChipAccount | null;
  onChip?: () => void;
  /** Wraps the chip, e.g. in the account menu trigger. */
  chipSlot?: (chip: ReactNode) => ReactNode;
  tab: "inbox" | "starred";
  inboxCount: number;
  onTab: (t: "inbox" | "starred") => void;
  onSearch: () => void;
}) {
  const chip = <AccountChip accounts={accounts} current={current} pinned={pinned} onClick={onChip} />;
  return (
    <header
      data-tauri-drag-region
      className="relative flex h-[52px] shrink-0 items-center border-b border-line bg-sidebar pr-4"
    >
      {!inTauri && (
        // Stand-ins for the native window controls in browser fixture mode, for screenshots.
        <div aria-hidden className="absolute left-[18px] flex items-center gap-2">
          <span className="size-3 rounded-full bg-[#ff5f57]" />
          <span className="size-3 rounded-full bg-[#febc2e]" />
          <span className="size-3 rounded-full bg-[#28c840]" />
        </div>
      )}
      <div className="absolute" style={{ left: "calc(var(--col-left) - 210px)" }}>
        {chipSlot ? chipSlot(chip) : chip}
      </div>
      <nav className="absolute flex items-center gap-0.5" style={{ left: "calc(var(--col-left) - 10px)" }}>
        <ViewTab label="Inbox" count={inboxCount} active={tab === "inbox"} onClick={() => onTab("inbox")} />
        <ViewTab label="Starred" active={tab === "starred"} onClick={() => onTab("starred")} />
      </nav>
      <div data-tauri-drag-region className="flex-1" />
      <SearchTrigger onClick={onSearch} />
    </header>
  );
}
