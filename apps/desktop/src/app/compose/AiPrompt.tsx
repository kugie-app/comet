import { Icon, Kbd } from "@comet/ui";
import { useEffect, useRef, useState } from "react";

/** Plain text from the model as editor HTML: blank lines split paragraphs, single breaks stay. */
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * Write with AI: one line of instruction. Built in code from the kit; the composer's ⌘J opens it.
 * An empty draft is written from scratch; a draft with text is rewritten.
 */
export function AiPrompt({
  rewriting,
  busy,
  error,
  onRun,
  onClose,
}: {
  rewriting: boolean;
  busy: boolean;
  error: string | null;
  onRun: (instruction: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div className="flex flex-col gap-1.5 border-t border-line bg-accent/[0.06] px-4 py-2.5">
      <form
        className="flex items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onRun(value);
        }}
      >
        <Icon name="sparkle" className={busy ? "animate-pulse text-accent" : "text-ink-soft"} />
        <input
          ref={input}
          aria-label="Tell AI what to write"
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
          placeholder={rewriting ? "How should it change? Shorter, warmer, more formal…" : "What should it say? “Say yes to Thursday and ask for the agenda”"}
          className="h-7 flex-1 bg-transparent text-ui text-ink outline-none placeholder:text-ink-faint disabled:opacity-60"
        />
        <span className="text-meta text-ink-faint">{busy ? "Writing…" : rewriting ? "Rewrite" : "Write"}</span>
        <Kbd size="sm">↵</Kbd>
      </form>
      {error && (
        <p role="alert" className="pl-6 text-meta text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
