import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Icon,
  cn,
} from "@comet/ui";
import type { Account } from "../../lib/types";
import { chipAccount } from "../data";

/** The account a message goes out from. ⌃1…⌃9 also switch it while composing. */
export function FromPicker({
  accounts,
  value,
  onChange,
  small,
}: {
  accounts: Account[];
  value: string;
  onChange: (id: string) => void;
  small?: boolean;
}) {
  const current = accounts.find((a) => a.id === value);
  const chip = current ? chipAccount(current) : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`From: ${chip?.name ?? value}`}
        className={cn(
          "flex items-center gap-2 rounded-pill border border-line bg-white/[0.03] pr-2.5 pl-[3px] outline-none hover:border-line-strong",
          small ? "h-6" : "h-7",
        )}
      >
        {chip && <Avatar initials={chip.name[0] ?? "?"} color={chip.color} size={22} />}
        <span className="text-ui font-medium tracking-ui text-ink">{chip?.name ?? value}</span>
        <span className="text-meta text-ink-faint">{chip?.domain}</span>
        <Icon name="chevronDown" size={10} className="text-ink-faint" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {accounts.map((a) => {
          const c = chipAccount(a);
          return (
            <DropdownMenuItem key={a.id} onSelect={() => onChange(a.id)}>
              <Avatar initials={c.name[0] ?? "?"} color={c.color} size={18} />
              <span className="flex-1">
                {c.name} <span className="text-ink-faint">{a.id}</span>
              </span>
              {a.position < 9 && <DropdownMenuShortcut>⌃{a.position + 1}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
