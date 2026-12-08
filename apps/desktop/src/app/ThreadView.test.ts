import { describe, expect, it } from "vitest";
import type { Message } from "../lib/types";
import { fileSize, fileType, threadMeta } from "./ThreadView";

const msg = (from: [string, string], to: [string, string][], labels: string[] = []): Message =>
  ({
    accountId: "you@kugie.app",
    from: { name: from[0], email: from[1] },
    to: to.map(([name, email]) => ({ name, email })),
    cc: [],
    labels,
  }) as unknown as Message;

describe("thread details", () => {
  it("names the people in a thread, you last", () => {
    expect(
      threadMeta([
        msg(["Bima Santoso", "bima@x"], [["You", "you@kugie.app"]]),
        msg(["You", "you@kugie.app"], [["Ayu Pratiwi", "ayu@x"]], ["SENT"]),
        msg(["Ayu Pratiwi", "ayu@x"], [["You", "you@kugie.app"], ["Bima Santoso", "bima@x"]]),
      ]),
    ).toBe("3 messages · Bima Santoso, Ayu Pratiwi and you");
  });

  it("formats attachment sizes and types", () => {
    expect(fileSize(219_136)).toBe("214 KB");
    expect(fileSize(3_500_000)).toBe("3.3 MB");
    expect(fileType({ mime: "application/pdf", filename: "a.pdf" })).toBe("PDF");
    expect(fileType({ mime: "image/png", filename: "a.png" })).toBe("IMG");
    expect(fileType({ mime: "application/octet-stream", filename: "a.zip" })).toBe("ZIP");
  });
});
