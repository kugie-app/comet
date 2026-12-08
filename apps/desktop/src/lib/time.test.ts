import { describe, expect, it } from "vitest";
import { ago, rowTime } from "./time";

const now = new Date(2026, 11, 8, 10, 12).getTime();

describe("rowTime", () => {
  it("shows the time today, the weekday this week, the date otherwise", () => {
    expect(rowTime(new Date(2026, 11, 8, 9, 41).getTime(), now)).toBe("9:41");
    expect(rowTime(new Date(2026, 11, 7, 18, 0).getTime(), now)).toBe("Mon");
    expect(rowTime(new Date(2026, 10, 2).getTime(), now)).toBe("2 Nov");
    expect(rowTime(new Date(2025, 10, 2).getTime(), now)).toBe("2 Nov 2025");
  });
  it("describes sync age", () => {
    expect(ago(now - 30_000, now)).toBe("just now");
    expect(ago(now - 600_000, now)).toBe("10 min ago");
    expect(ago(null, now)).toBe("not yet");
  });
});
