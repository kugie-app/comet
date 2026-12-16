import { describe, expect, it } from "vitest";
import { scrub } from "./scrub";

describe("scrub", () => {
  it("masks addresses and cuts URLs to their host, like the Rust side", () => {
    expect(scrub("sync failed for ayu.pratiwi+news@kugie.app: GET https://gmail.googleapis.com/gmail/v1/users/me/messages/18c?format=raw")).toBe(
      "sync failed for <email>: GET https://gmail.googleapis.com/…",
    );
    expect(scrub("open http://user:pw@example.com/x")).toBe("open http://example.com/…");
    expect(scrub("open https://example.com")).toBe("open https://example.com");
    expect(scrub("mailto:rani@x.co")).toBe("mailto:<email>");
    expect(scrub("ipc_slow cmd=threads_act ms=3200")).toBe("ipc_slow cmd=threads_act ms=3200");
  });
});

describe("scrub, beyond addresses and links", () => {
  it("masks quoted data, home folders, IPs, phones and long numbers, like the Rust side", () => {
    expect(scrub(`Unexpected token 'H', "Hello Ayu, lunch?" is not valid JSON`)).toBe(`Unexpected token 'H', "…" is not valid JSON`);
    expect(scrub("Cannot read properties of undefined (reading 'id')")).toBe("Cannot read properties of undefined (reading 'id')");
    expect(scrub("'a long single-quoted subject line here'")).toBe("'…'");
    expect(scrub("at /Users/seta/Applications/Comet.app/x")).toBe("at /Users/<user>/Applications/Comet.app/x");
    expect(scrub("peer 192.168.1.20 refused")).toBe("peer <ip> refused");
    expect(scrub("call +62 812-3456-7890 now")).toBe("call <phone> now");
    expect(scrub("card 4111111111111111")).toBe("card <number>");
    expect(scrub("Comet 0.1.2 on macOS 15.2.1")).toBe("Comet 0.1.2 on macOS 15.2.1");
  });
});
