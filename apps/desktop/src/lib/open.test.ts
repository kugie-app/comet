import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyLink, openUrl, setMailtoHandler } from "./open";

describe("classifyLink", () => {
  it("reads links the way the browser does", () => {
    expect(classifyLink("https://example.com/a")).toEqual({ kind: "web", url: "https://example.com/a" });
    expect(classifyLink("  \n https://example.com/a\n")).toEqual({ kind: "web", url: "https://example.com/a" });
    expect(classifyLink("HTTP://EXAMPLE.COM")).toEqual({ kind: "web", url: "HTTP://EXAMPLE.COM" });
    expect(classifyLink("//cdn.example.com/x")).toEqual({ kind: "web", url: "https://cdn.example.com/x" });
    expect(classifyLink(" mailto:ayu@example.com")).toEqual({ kind: "mailto", url: "mailto:ayu@example.com" });
  });

  it("refuses what has no meaning outside the message", () => {
    for (const href of ["javascript:alert(1)", "cid:logo", "/relative", "#top", "", null, undefined])
      expect(classifyLink(href)).toBeNull();
  });
});

describe("openUrl", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hands mailto links to the composer", async () => {
    const seen: string[] = [];
    const off = setMailtoHandler((u) => seen.push(u));
    await openUrl("mailto:ayu@example.com?subject=Hi");
    off();
    expect(seen).toEqual(["mailto:ayu@example.com?subject=Hi"]);
  });

  it("opens padded web links instead of dropping them", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await openUrl("\n  https://example.com/track?id=1");
    expect(open).toHaveBeenCalledWith("https://example.com/track?id=1", "_blank", "noopener");
  });
});
