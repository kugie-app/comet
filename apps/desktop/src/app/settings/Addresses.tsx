import {
  AddressTag,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
} from "@comet/ui";
import { useEffect, useState } from "react";
import { call } from "../../lib/ipc";
import type { InboxAddress } from "../../lib/types";
import { ColorPicker } from "../accounts/common";
import { TextButton } from "../accounts/Sheet";
import { type AddressPref, addressLabel, addressTag, saveAddressPref, useAddressPrefs } from "../addresses";

/**
 * Settings › Accounts › Addresses: the Google Groups, aliases and plus-addresses mail came in
 * on. Each shows as a chip on inbox rows; here it can be renamed, coloured or hidden.
 */
export function AddressesSection() {
  const [list, setList] = useState<InboxAddress[] | null>(null);
  const [editing, setEditing] = useState<InboxAddress | null>(null);
  const prefs = useAddressPrefs();
  useEffect(() => {
    call("addresses_list").then(setList, () => setList([]));
  }, []);
  if (!list || list.length === 0) return null;
  return (
    <section aria-label="Addresses" className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1">
        <h2 className="text-ui font-medium text-ink">Addresses</h2>
        <p className="text-meta text-ink-faint">
          Groups and aliases your mail came in on. Their mail shows a chip with the name, and ⇧A shows one at a time.
        </p>
      </div>
      <ul className="flex flex-col rounded-panel border border-line bg-raised">
        {list.map((a, i) => {
          const pref = prefs[a.email] ?? {};
          const tag = addressTag({ via: a }, { ...prefs, [a.email]: { ...pref, hidden: false } });
          return (
            <li key={a.email} className={cn("flex h-[52px] items-center gap-3 pr-3 pl-4 hover:bg-hover", i < list.length - 1 && "border-b border-line")}>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className={cn("flex items-center", pref.hidden && "opacity-50")}>{tag && <AddressTag {...tag} />}</span>
                <span className="truncate text-meta text-ink-faint">
                  {a.email} · {a.threads.toLocaleString("en")} conversation{a.threads === 1 ? "" : "s"}
                  {pref.hidden ? " · chip hidden" : ""}
                </span>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`${addressLabel(a, prefs)} options`}
                  className="flex size-7 shrink-0 items-center justify-center rounded-row text-ink-soft outline-none hover:bg-white/[0.08] hover:text-ink focus-visible:outline-2 focus-visible:outline-accent data-[state=open]:bg-white/[0.08] data-[state=open]:text-ink"
                >
                  <Icon name="more" strokeWidth={2} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-[200px]">
                  <DropdownMenuItem onSelect={() => setEditing(a)}>Rename and colour</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void saveAddressPref(a.email, { ...pref, hidden: !pref.hidden })}>
                    {pref.hidden ? "Show the chip" : "Hide the chip"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>
      {editing && <EditDialog address={editing} pref={prefs[editing.email] ?? {}} onClose={() => setEditing(null)} />}
    </section>
  );
}

function EditDialog({ address, pref, onClose }: { address: InboxAddress; pref: AddressPref; onClose: () => void }) {
  const [name, setName] = useState(addressLabel(address, { [address.email]: pref }));
  const [color, setColor] = useState(pref.color ?? 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="w-[400px] gap-4">
        <DialogTitle className="text-ui font-medium text-ink">Rename {address.email}</DialogTitle>
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void saveAddressPref(address.email, { ...pref, name: name.trim() || undefined, color: color || undefined }).then(onClose);
          }}
        >
          <label className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-meta text-ink-faint">Name</span>
            <input
              autoFocus
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              className="h-8 flex-1 rounded-control border border-line bg-panel px-2.5 text-ui text-ink outline-none focus:border-accent focus:shadow-[0_0_0_3px_rgb(94_106_210_/_18%)]"
            />
          </label>
          <div className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-meta text-ink-faint">Colour</span>
            <ColorPicker value={color} onChange={setColor} taken={[]} />
            {color !== 0 && <TextButton onClick={() => setColor(0)}>None</TextButton>}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <TextButton onClick={onClose}>Cancel</TextButton>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
