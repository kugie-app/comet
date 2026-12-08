import { describe, expect, it } from "vitest";
import { call, inTauri } from "./ipc";

describe("ipc in fixture mode", () => {
  it("answers from the fixture backend outside Tauri", async () => {
    expect(inTauri).toBe(false);
    const accounts = await call("accounts_list");
    expect(accounts.map((a) => a.name)).toEqual(["Work", "Personal"]);
    await call("account_rename", { id: "you@gmail.com", name: "Home" });
    expect((await call("accounts_list"))[1]!.name).toBe("Home");
  });

  it("rejects a malformed client ID like the Rust side does", async () => {
    await expect(call("oauth_client_set", { clientId: "nope", clientSecret: "x" })).rejects.toMatchObject({ kind: "invalid" });
  });
});
