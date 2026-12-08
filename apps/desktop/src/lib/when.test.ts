import { describe, expect, it } from "vitest";
import { presets, toLocalInput, whenLabel } from "./when";

// Tuesday 8 December 2026, 10:12 local.
const tue = new Date(2026, 11, 8, 10, 12).getTime();

describe("presets", () => {
  it("offers later today, tomorrow, Monday and next week on a weekday morning", () => {
    const p = presets(tue);
    expect(p.map((x) => x.id)).toEqual(["today", "tomorrow", "monday", "week"]);
    expect(new Date(p[0]!.at).getHours()).toBe(18);
    expect(new Date(p[2]!.at).getDay()).toBe(1);
    expect(new Date(p[2]!.at).getDate()).toBe(14);
  });

  it("drops later today in the evening and Monday on a Sunday", () => {
    const sundayEvening = new Date(2026, 11, 13, 20, 0).getTime();
    expect(presets(sundayEvening).map((x) => x.id)).toEqual(["tomorrow", "week"]);
  });
});

describe("labels", () => {
  it("says today, tomorrow or the date", () => {
    expect(whenLabel(new Date(2026, 11, 8, 18, 0).getTime(), tue)).toBe("today, 18:00");
    expect(whenLabel(new Date(2026, 11, 9, 8, 0).getTime(), tue)).toBe("tomorrow, 08:00");
    expect(whenLabel(new Date(2026, 11, 14, 8, 0).getTime(), tue)).toBe("Mon 14 Dec, 08:00");
    expect(toLocalInput(tue)).toBe("2026-12-08T10:12");
  });
});
