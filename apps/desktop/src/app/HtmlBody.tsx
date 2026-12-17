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
  const sink = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(24);

  // Keys pressed after clicking into the message must still reach Comet's shortcuts. A key goes to
  // the focused frame, and WebKit runs no listener inside this one (no `allow-scripts`), so the
  // frame must not keep focus: when it takes it, focus moves to the wrapper around it. The
  // selection made in the frame stays, and ⌘C copies it from here.
  useEffect(() => {
    // The window blurs when focus moves into a child frame.
    const onBlur = () =>
      setTimeout(() => {
        if (ref.current && document.activeElement === ref.current) sink.current?.focus({ preventScroll: true });
      });
    const onCopy = (e: ClipboardEvent) => {
      if (document.activeElement !== sink.current || !e.clipboardData) return;
      const doc = ref.current?.contentDocument;
      const sel = ref.current?.contentWindow?.getSelection();
      if (!doc || !sel || sel.isCollapsed) return;
      const box = doc.createElement("div");
      for (let i = 0; i < sel.rangeCount; i++) box.appendChild(sel.getRangeAt(i).cloneContents());
      e.clipboardData.setData("text/plain", sel.toString());
      e.clipboardData.setData("text/html", box.innerHTML);
      e.preventDefault();
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopy);
    return () => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("copy", onCopy);
    };
  }, []);

  useEffect(() => onBlocked?.(prepared.blocked), [prepared.blocked, onBlocked]);

  const onLoad = () => {
    const doc = ref.current?.contentDocument;
    if (!doc) return;
    const measure = () => setHeight(Math.ceil(doc.documentElement.scrollHeight));
    measure();
    new ResizeObserver(measure).observe(doc.body);
    // Links open in the browser (or the composer, for mailto:). Capture phase, so nothing in the
    // message can stop the click first; auxclick covers the middle button.
    // In the app this never runs: WebKit runs no listener on a document sandboxed without
    // `allow-scripts`. There, a link click (every link has target=_blank) becomes a new-window
    // request, which `main_window` in src-tauri/src/lib.rs routes. This covers the browser build.
    const onLink = (e: MouseEvent) => {
      if (e.type === "auxclick" && e.button !== 1) return;
      const target = e.target as Node | null;
      // Nodes come from the iframe's realm, so `instanceof Element` would be false: check nodeType.
      const el = target?.nodeType === 1 ? (target as Element) : target?.parentElement;
      const a = el?.closest?.("a[href], area[href]");
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      void openUrl(a.getAttribute("href") ?? "");
    };
    doc.addEventListener("click", onLink, true);
    doc.addEventListener("auxclick", onLink, true);
  };

  return (
    <div ref={sink} tabIndex={-1} className="flex flex-col gap-2 outline-none">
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
