import { describe, expect, it } from "vitest";
import type { Thread } from "../lib/types";
import { addressLabel, addressTag, parsePrefs, subjectWithoutTag } from "./addresses";

const company = { name: "Company", email: "company@kugie.app" };

describe("addresses", () => {
  it("labels an address by what the user set, then the group's name, then the address", () => {
    expect(addressLabel(company)).toBe("Company");
    expect(addressLabel(company, { "company@kugie.app": { name: "Kugie" } })).toBe("Kugie");
    expect(addressLabel({ name: "", email: "you+shop@kugie.app" })).toBe("shop");
    expect(addressLabel({ name: "", email: "hello@kugie.app" })).toBe("hello");
  });

  it("drops the group's own subject prefix, and only that", () => {
    expect(subjectWithoutTag("[company] Your invoice", company)).toBe("Your invoice");
    expect(subjectWithoutTag("[Company]Your invoice", company)).toBe("Your invoice");
    expect(subjectWithoutTag("[urgent] Your invoice", company)).toBe("[urgent] Your invoice");
    expect(subjectWithoutTag("[company] Your invoice", null)).toBe("[company] Your invoice");
    expect(subjectWithoutTag("[company]", company)).toBe("[company]");
  });

  it("hides the chip when asked, and colours it when set", () => {
    const t = { via: company } as Thread;
    expect(addressTag(t, {})).toEqual({ label: "Company", color: undefined });
    expect(addressTag(t, { "company@kugie.app": { hidden: true } })).toBeUndefined();
    expect(addressTag(t, { "company@kugie.app": { color: 2 } })?.color).toBe("var(--color-account-2)");
    expect(addressTag({ via: null } as Thread, {})).toBeUndefined();
  });

  it("reads broken settings as none", () => {
    expect(parsePrefs("not json")).toEqual({});
    expect(parsePrefs(null)).toEqual({});
  });
});
