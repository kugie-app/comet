import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { cmd: string; args: unknown; resolve: () => void; reject: (e: unknown) => void }[] = [];
vi.mock("../lib/ipc", () => ({
  call: (cmd: string, args: unknown) =>
    new Promise<void>((resolve, reject) => calls.push({ cmd, args, resolve, reject })),
}));
const toast = Object.assign(vi.fn(), { dismiss: vi.fn() });
vi.mock("@comet/ui", () => ({ toast }));

const { act, undo } = await import("./actions");
const ref = { account: "me@x.com", id: "t1" };

describe("act", () => {
  beforeEach(() => {
    calls.length = 0;
    toast.mockClear();
  });

  it("shows the toast and Undo before the backend answers", async () => {
    const done = act([ref], "archive", "Archived");
    expect(toast).toHaveBeenCalledWith("Archived", expect.objectContaining({ action: expect.anything() }));
    expect(calls.map((c) => c.cmd)).toEqual(["threads_act"]);
    // Undo works while the first call is still out.
    void undo();
    expect(calls[1]).toMatchObject({ cmd: "threads_act", args: { action: "unarchive" } });
    calls[0]!.resolve();
    await done;
  });

  it("shows the error when the action fails", async () => {
    const done = act([ref], "star", "Starred");
    calls[0]!.reject({ kind: "store", message: "disk full" });
    await done;
    expect(toast).toHaveBeenLastCalledWith(expect.stringContaining("disk full"));
  });
});
