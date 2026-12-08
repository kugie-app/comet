import { RecipientToken, colorFor, initialsOf } from "@comet/ui";
import { useEffect, useRef, useState } from "react";
import { cn } from "@comet/ui";
import { call } from "../../lib/ipc";
import type { Addr } from "../../lib/types";
import { parseAddress } from "./draft";

/** Tokens plus a text field with suggestions from people you've mailed. */
export function Recipients({
  value,
  onChange,
  autoFocus,
  label,
}: {
  value: Addr[];
  onChange: (v: Addr[]) => void;
  autoFocus?: boolean;
  label: string;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Addr[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = text.trim();
    if (!q) {
      setFound([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      call("contacts_search", { query: q }).then(
        (r) => {
          if (!live) return;
          const have = new Set(value.map((a) => a.email.toLowerCase()));
          setFound(r.filter((a) => !have.has(a.email.toLowerCase())));
          setActive(0);
        },
        () => {},
      );
    }, 80);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, value]);

  const add = (a: Addr) => {
    if (!value.some((x) => x.email.toLowerCase() === a.email.toLowerCase())) onChange([...value, a]);
    setText("");
    setFound([]);
  };
  const commit = () => {
    const pick = found[active];
    if (pick) return add(pick), true;
    const typed = parseAddress(text);
    if (typed) return add(typed), true;
    return false;
  };

  return (
    <div className="relative flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-2" onClick={() => input.current?.focus()}>
      {value.map((a) => (
        <RecipientToken
          key={a.email}
          name={a.name || a.email}
          initials={initialsOf(a.name || a.email)}
          color={colorFor(a.email)}
          onRemove={() => onChange(value.filter((x) => x !== a))}
        />
      ))}
      <input
        ref={input}
        aria-label={label}
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const typed = parseAddress(text);
          if (typed) add(typed);
        }}
        onPaste={(e) => {
          const parts = e.clipboardData.getData("text").split(/[,;\n]+/).map(parseAddress);
          if (parts.length > 1 && parts.every(Boolean)) {
            e.preventDefault();
            onChange([...value, ...(parts as Addr[])]);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && found.length) {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, found.length - 1));
          } else if (e.key === "ArrowUp" && found.length) {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if ((e.key === "Enter" || e.key === "Tab" || e.key === "," || e.key === ";") && text.trim()) {
            if (commit()) e.preventDefault();
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1));
          } else if (e.key === "Escape" && found.length) {
            e.stopPropagation();
            setFound([]);
          }
        }}
        className="h-6 min-w-[120px] flex-1 bg-transparent text-ui tracking-ui text-ink outline-none"
      />
      {found.length > 0 && (
        <div
          role="listbox"
          aria-label="Suggestions"
          className="absolute top-full left-0 z-20 mt-1 flex w-[320px] flex-col rounded-panel border border-line-strong bg-floating p-1.5 shadow-floating"
        >
          {found.map((a, i) => (
            <button
              key={a.email}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                add(a);
              }}
              onMouseMove={() => setActive(i)}
              className={cn(
                "flex h-8 items-center gap-2 rounded-row px-2 text-left text-ui",
                i === active ? "bg-selected text-ink" : "text-ink-2",
              )}
            >
              <span className="truncate">{a.name || a.email}</span>
              {a.name && <span className="truncate text-meta text-ink-faint">{a.email}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
