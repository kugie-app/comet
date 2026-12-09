import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Icon,
} from "@comet/ui";
import type { ReactNode } from "react";
import type { Account } from "../../lib/types";
import { AccountAvatar, shortcutOf } from "./common";

/**
 * Paper 10: Component/AccountMenu. The avatar in the title bar opens it: show mail from all accounts or one,
 * add an account, or manage them in Settings.
 */
export function AccountMenu({
  chip,
  accounts,
  pinnedId,
  onPin,
  onAdd,
  onManage,
  open,
  onOpenChange,
}: {
  chip: ReactNode;
  accounts: Account[];
  pinnedId: string | null;
  onPin: (id: string | null) => void;
  onAdd: () => void;
  onManage: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>{chip}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[288px]">
        <DropdownMenuLabel>Show mail from</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => onPin(null)}>
          <span className="flex w-[18px] justify-center">{pinnedId === null && <Icon name="check" className="!text-ink" />}</span>
          <span className={pinnedId === null ? "flex-1 text-ink" : "flex-1"}>All accounts</span>
          <DropdownMenuShortcut>⌃0</DropdownMenuShortcut>
        </DropdownMenuItem>
        {accounts.map((a) => {
          const key = shortcutOf(a);
          const on = pinnedId === a.id;
          return (
            <DropdownMenuItem key={a.id} className="h-10" onSelect={() => onPin(a.id)} aria-checked={on}>
              <AccountAvatar account={a} size={18} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={on ? "text-ui leading-[18px] text-ink" : "text-ui leading-[18px]"}>{a.name}</span>
                <span className="truncate text-meta leading-[14px] text-ink-faint">{a.id}</span>
              </span>
              {on && <Icon name="check" className="!text-ink" />}
              {key && <DropdownMenuShortcut className="ml-0">{key}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onAdd}>
          <Icon name="plus" />
          <span className="flex-1">Add Gmail account…</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onManage}>
          <Icon name="settings" />
          <span className="flex-1">Manage accounts</span>
          <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
