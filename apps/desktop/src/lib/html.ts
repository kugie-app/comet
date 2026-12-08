/**
 * Mail HTML, made safe to show: no scripts, no remote loads until the user allows them, inline
 * `cid:` images swapped for data URLs. The result is a whole document for a sandboxed iframe
 * whose CSP is the real guard; the rewriting here only decides what the user is told.
 */

export type PreparedHtml = {
  doc: string;
  /** Remote images (and CSS backgrounds) held back. */
  blocked: number;
  /** The message sets its own background, so it is shown on white, as its author designed it. */
  ownCanvas: boolean;
  /** A quoted earlier message was folded away. */
  hasQuote: boolean;
};

const REMOTE = /^(https?:)?\/\//i;
const CSS_URL = /url\(\s*(['"]?)(https?:)?\/\/[^)]*\1\s*\)/gi;
const DROP = "script,iframe,frame,frameset,object,embed,applet,base,link,meta,form,input,button,select,textarea";

export function prepareHtml(
  html: string,
  opts: { remoteImages: boolean; inline?: Record<string, string>; showQuote?: boolean },
): PreparedHtml {
  const dom = new DOMParser().parseFromString(html, "text/html");
  dom.querySelectorAll(DROP).forEach((el) => el.remove());
  let blocked = 0;

  for (const el of Array.from(dom.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
      else if (/^(href|src|action|formaction|xlink:href)$/i.test(attr.name) && /^\s*(javascript|vbscript|data:text)/i.test(attr.value))
        el.removeAttribute(attr.name);
    }
    if (el.tagName === "A") {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }
    if (el.tagName === "IMG") {
      const src = el.getAttribute("src") ?? "";
      if (src.startsWith("cid:")) {
        const data = opts.inline?.[src.slice(4).replace(/^<|>$/g, "")];
        if (data) el.setAttribute("src", data);
        else el.removeAttribute("src");
      } else if (REMOTE.test(src)) {
        const w = Number(el.getAttribute("width") ?? 0);
        const h = Number(el.getAttribute("height") ?? 0);
        const pixel = w > 0 && w <= 2 && h > 0 && h <= 2;
        if (pixel) {
          // Tracking pixels never load, even when images are allowed.
          el.remove();
          continue;
        }
        if (!opts.remoteImages) {
          blocked++;
          el.removeAttribute("src");
          el.removeAttribute("srcset");
          el.setAttribute("data-blocked", "");
        }
      }
    }
    const bg = el.getAttribute("background");
    if (bg && REMOTE.test(bg) && !opts.remoteImages) {
      blocked++;
      el.removeAttribute("background");
    }
    const style = el.getAttribute("style");
    if (style && !opts.remoteImages && CSS_URL.test(style)) {
      CSS_URL.lastIndex = 0;
      blocked += style.match(CSS_URL)?.length ?? 0;
      el.setAttribute("style", style.replace(CSS_URL, "none"));
    }
    CSS_URL.lastIndex = 0;
  }
  dom.querySelectorAll("style").forEach((s) => {
    if (!opts.remoteImages && CSS_URL.test(s.textContent ?? "")) {
      CSS_URL.lastIndex = 0;
      s.textContent = (s.textContent ?? "").replace(CSS_URL, "none");
    }
    CSS_URL.lastIndex = 0;
  });

  const quotes = dom.querySelectorAll(".gmail_quote, blockquote[type=cite], #appendonsend, .yahoo_quoted");
  const hasQuote = quotes.length > 0;
  if (hasQuote && !opts.showQuote) quotes.forEach((q) => q.remove());

  const ownCanvas = !!dom.querySelector("[bgcolor], [style*='background']") || /background/i.test(
    Array.from(dom.querySelectorAll("style")).map((s) => s.textContent).join(""),
  );

  const img = opts.remoteImages ? "data: https: http:" : "data:";
  const csp = `default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data:`;
  const theme = ownCanvas
    ? "html{background:#fff;color:#1b1b1f}"
    : "html{background:transparent;color:#d0d6e0}a{color:#828fff}";
  const base = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${theme}
body{margin:0;padding:${ownCanvas ? "16px" : "0"};font:15px/24px Inter,system-ui,sans-serif;letter-spacing:-0.011em;overflow-wrap:anywhere}
img{max-width:100%;height:auto}img[data-blocked]{display:none}table{max-width:100%}pre{white-space:pre-wrap}
p{margin:0 0 12px}</style>`;
  return { doc: `<!doctype html><html><head>${base}</head><body>${dom.body.innerHTML}</body></html>`, blocked, ownCanvas, hasQuote };
}

/** A plain-text paragraph split into text and the web links in it. Trailing punctuation stays text. */
export function linkParts(text: string): ({ text: string } | { href: string; text: string })[] {
  const out: ({ text: string } | { href: string; text: string })[] = [];
  const re = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
  let at = 0;
  for (const m of text.matchAll(re)) {
    let url = m[0];
    // Drop trailing punctuation, but keep a closing bracket the URL opened, as in Wikipedia links.
    const count = (c: string) => url.split(c).length - 1;
    while (/[.,;:!?\]'>]$/.test(url) || (url.endsWith(")") && count(")") > count("("))) url = url.slice(0, -1);
    const start = m.index ?? 0;
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ href: /^www\./i.test(url) ? `https://${url}` : url, text: url });
    at = start + url.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** Plain-text bodies: paragraphs, with a trailing quoted reply split off. */
export function splitPlainText(text: string): { paragraphs: string[]; quote: string | null } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let cut = lines.findIndex((l, i) => /^On .+wrote:\s*$/.test(l) || (l.startsWith(">") && lines.slice(i).every((x) => x.startsWith(">") || !x.trim())));
  if (cut < 0) cut = lines.length;
  const body = lines.slice(0, cut).join("\n").trim();
  const quote = lines.slice(cut).join("\n").trim() || null;
  return { paragraphs: body ? body.split(/\n{2,}/) : [], quote };
}
