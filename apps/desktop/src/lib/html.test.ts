import { describe, expect, it } from "vitest";
import { linkParts, prepareHtml, splitPlainText } from "./html";

describe("prepareHtml", () => {
  it("removes scripts and handlers and blocks remote images", () => {
    const r = prepareHtml(
      `<p onclick="x()">Hi</p><script>alert(1)</script><img src="https://a.example/1.png"><img src="https://t.example/p.gif" width="1" height="1"><div style="background:url(https://b.example/bg.png)">x</div><a href="javascript:alert(1)">bad</a>`,
      { remoteImages: false },
    );
    expect(r.doc).not.toContain("<script");
    expect(r.doc).not.toContain("onclick");
    expect(r.doc).not.toContain("javascript:");
    expect(r.doc).not.toContain("t.example");
    expect(r.doc).not.toContain("a.example/1.png");
    expect(r.blocked).toBe(2);
    expect(r.doc).toContain("img-src data:;");
  });

  it("loads remote images when allowed, but never tracking pixels", () => {
    const r = prepareHtml(`<img src="https://a.example/1.png"><img src="https://t.example/p.gif" width="1" height="1">`, {
      remoteImages: true,
    });
    expect(r.blocked).toBe(0);
    expect(r.doc).toContain("a.example/1.png");
    expect(r.doc).not.toContain("t.example");
    expect(r.doc).toContain("img-src data: https: http:");
  });

  it("swaps cid images for data URLs and folds quotes", () => {
    const r = prepareHtml(`<img src="cid:logo@x"><div class="gmail_quote">old</div>`, {
      remoteImages: false,
      inline: { "logo@x": "data:image/png;base64,AA" },
    });
    expect(r.doc).toContain('src="data:image/png;base64,AA"');
    expect(r.hasQuote).toBe(true);
    expect(r.doc).not.toContain("old");
  });

  it("keeps a designed email on its own canvas", () => {
    expect(prepareHtml(`<table bgcolor="#eee"><tr><td>x</td></tr></table>`, { remoteImages: false }).ownCanvas).toBe(true);
    expect(prepareHtml(`<p>plain</p>`, { remoteImages: false }).ownCanvas).toBe(false);
  });
});

describe("splitPlainText", () => {
  it("splits paragraphs and the quoted reply", () => {
    const r = splitPlainText("Hi both,\n\nSee attached.\n\nOn Fri, Ayu wrote:\n> earlier");
    expect(r.paragraphs).toEqual(["Hi both,", "See attached."]);
    expect(r.quote).toContain("> earlier");
  });
});

describe("linkParts", () => {
  it("links web addresses in plain text and leaves the punctuation after them", () => {
    const parts = linkParts("Open Terradium's page: https://track.example/3ts/www.site.com%2Fp/1/x-. Or see www.site.com, (or https://en.wikipedia.org/wiki/Comet_(film)).");
    expect(parts.filter((p) => "href" in p)).toEqual([
      { href: "https://track.example/3ts/www.site.com%2Fp/1/x-", text: "https://track.example/3ts/www.site.com%2Fp/1/x-" },
      { href: "https://www.site.com", text: "www.site.com" },
      { href: "https://en.wikipedia.org/wiki/Comet_(film)", text: "https://en.wikipedia.org/wiki/Comet_(film)" },
    ]);
    expect(parts.map((p) => p.text).join("")).toContain("x-. Or see");
    expect(linkParts("no links here")).toEqual([{ text: "no links here" }]);
  });
});
