import { NavIcon, SearchField } from "@comet/ui";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { inTauri } from "../lib/ipc";

export type NavTab = "inbox" | "starred" | "search";

/**
 * Paper 10: TitleBar. Starred · Inbox · Search sit centred on the window; while searching they
 * turn into the search field. The account avatar sits on the right. Nothing else, so nothing
 * has to line up with anything but the middle.
 */
export function TitleBar({
  active,
  onTab,
  search,
  account,
}: {
  active: NavTab;
  onTab: (t: NavTab) => void;
  /** The search field's state; null shows the nav icons. */
  search: { value: string; onChange: (v: string) => void; onClose: () => void; onDone: () => void } | null;
  /** The account avatar and its menu. */
  account: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const open = search !== null;
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  return (
    <header data-tauri-drag-region className="relative flex h-[52px] shrink-0 items-center pr-4 pl-[18px]">
      <div data-tauri-drag-region className="flex flex-1 items-center gap-2">
        {!inTauri && (
          // Stand-ins for the native window controls in browser fixture mode, for screenshots.
          <>
            <span aria-hidden className="size-3 rounded-full bg-[#ff5f57]" />
            <span aria-hidden className="size-3 rounded-full bg-[#febc2e]" />
            <span aria-hidden className="size-3 rounded-full bg-[#28c840]" />
          </>
        )}
      </div>
      {search ? (
        <SearchField
          ref={input}
          aria-label="Search mail"
          placeholder="Search mail"
          value={search.value}
          onChange={(e) => search.onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              search.onClose();
            } else if (e.key === "Enter" || e.key === "ArrowDown") {
              // Hand the keyboard to the results: J/K, Enter and E work from there.
              e.preventDefault();
              e.stopPropagation();
              search.onDone();
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <nav aria-label="Views" className="flex shrink-0 items-center gap-1">
          <NavIcon icon="star" label="Starred" active={active === "starred"} onClick={() => onTab("starred")} />
          <NavIcon icon="inbox" label="Inbox" active={active === "inbox"} onClick={() => onTab("inbox")} />
          <NavIcon icon="search" label="Search (/)" active={active === "search"} onClick={() => onTab("search")} />
        </nav>
      )}
      <div data-tauri-drag-region className="flex flex-1 items-center justify-end">
        {account}
      </div>
    </header>
  );
}
