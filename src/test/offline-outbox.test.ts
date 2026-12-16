import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { clearOutbox, drainOutbox, enqueueOutbox, listOutbox, outboxScope } from "@/lib/offline-outbox";

const A = outboxScope("user-1", "biz-a");
const B = outboxScope("user-1", "biz-b");
const stamp = (businessId: string, id?: string) =>
  enqueueOutbox({ userId: "user-1", businessId, kind: "stamp", label: "Add a stamp", payload: { code: "ABC" }, ...(id ? { id } : {}) });

describe("on-device pending queue", () => {
  beforeEach(async () => { await clearOutbox(A); await clearOutbox(B); });

  it("keeps actions as saved on this device, separated by business", async () => {
    await stamp("biz-a");
    await stamp("biz-b");
    const a = await listOutbox(A);
    expect(a).toHaveLength(1);
    expect(a[0]?.state).toBe("saved_locally");
    expect(a[0]?.businessId).toBe("biz-a");
    expect(await listOutbox(B)).toHaveLength(1);
  });

  it("does not store the same action twice", async () => {
    await stamp("biz-a", "key-1");
    await stamp("biz-a", "key-1");
    expect(await listOutbox(A)).toHaveLength(1);
  });

  it("refuses credentials in a payload", async () => {
    await expect(enqueueOutbox({ userId: "user-1", businessId: "biz-a", kind: "x", label: "x", payload: { nested: { refresh_token: "t" } } })).rejects.toThrow("outbox_payload_refused");
  });

  it("removes an action only after the cloud confirms it, sending the same key each time", async () => {
    await stamp("biz-a", "key-1");
    await stamp("biz-a", "key-2");
    const seen: string[] = [];
    const down = await drainOutbox(A, { stamp: async (op) => { seen.push(op.id); throw new Error("Failed to fetch"); } });
    expect(down).toEqual({ committed: 0, rejected: 0, remaining: 2 });
    expect(seen).toEqual(["key-1"]);
    expect((await listOutbox(A))[0]?.state).toBe("sync_pending");

    const up = await drainOutbox(A, { stamp: async (op) => { seen.push(op.id); return "committed"; } });
    expect(up).toEqual({ committed: 2, rejected: 0, remaining: 0 });
    expect(seen).toEqual(["key-1", "key-1", "key-2"]);
  });

  it("keeps a refused action as failed and never retries it automatically", async () => {
    await stamp("biz-a", "key-1");
    let calls = 0;
    const handler = { stamp: async () => { calls += 1; return "rejected" as const; } };
    await drainOutbox(A, handler);
    await drainOutbox(A, handler);
    expect(calls).toBe(1);
    expect((await listOutbox(A))[0]?.state).toBe("sync_failed");
  });

  it("ignores a second sync started while one is running", async () => {
    await stamp("biz-a", "key-1");
    let calls = 0;
    const handler = { stamp: async () => { calls += 1; await new Promise((r) => setTimeout(r, 20)); return "committed" as const; } };
    await Promise.all([drainOutbox(A, handler), drainOutbox(A, handler)]);
    expect(calls).toBe(1);
  });
});
