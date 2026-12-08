import { useEffect, useMemo, useRef, useState } from "react";
import { prepareHtml } from "../lib/html";
import { openUrl } from "../lib/open";

/**
 * One message's HTML in a sandboxed iframe: no scripts (no `allow-scripts`), a CSP that only
 * lets remote images through once the user allows them, links opened in the browser.
 * `allow-same-origin` is there so the reader can size the frame and catch link clicks; with
 * scripts off the message itself can do nothing with it.
 */
export function HtmlBody({
  html,
  remoteImages,
  inline,
  onBlocked,
}: {
  html: string;
  remoteImages: boolean;
  inline?: Record<string, string>;
  onBlocked?: (n: number) => void;
}) {
  const [showQuote, setShowQuote] = useState(false);
  const prepared = useMemo(() => prepareHtml(html, { remoteImages, inline, showQuote }), [html, remoteImages, inline, showQuote]);
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(24);

  useEffect(() => onBlocked?.(prepared.blocked), [prepared.blocked, onBlocked]);

  const onLoad = () => {
    const doc = ref.current?.contentDocument;
    if (!doc) return;
    const measure = () => setHeight(Math.ceil(doc.documentElement.scrollHeight));
    measure();
    new ResizeObserver(measure).observe(doc.body);
    // Keys pressed after clicking into the message still reach Comet's shortcuts.
    doc.addEventListener("keydown", (e) => {
      const copy = new KeyboardEvent("keydown", e);
      window.dispatchEvent(copy);
      if (copy.defaultPrevented) e.preventDefault();
    });
    doc.addEventListener("click", (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      e.preventDefault();
      void openUrl(a.getAttribute("href") ?? "");
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <iframe
        ref={ref}
        title="Message"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={prepared.doc}
        onLoad={onLoad}
        style={{ height }}
        className={prepared.ownCanvas ? "w-full rounded-control bg-white" : "w-full"}
      />
      {prepared.hasQuote && (
        <button
          type="button"
          onClick={() => setShowQuote((v) => !v)}
          className="self-start rounded-row px-1.5 text-meta text-ink-faint hover:bg-hover hover:text-ink-soft"
        >
          {showQuote ? "Hide quoted text" : "•••"}
        </button>
      )}
    </div>
  );
}
