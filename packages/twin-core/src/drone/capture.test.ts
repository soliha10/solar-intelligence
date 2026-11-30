import { describe, expect, it, vi } from "vitest";
import { parseTwinEvent } from "@si/twin-core/hooks/useTwinSocket";
import { SerialQueue, withRetry } from "./capture";

vi.mock("@si/twin-core/services/twinApi", () => ({ missionsApi: {}, wsUrl: () => "ws://test" }));

const noSleep = () => Promise.resolve();

describe("withRetry", () => {
  it("retries transient failures with exponential backoff", async () => {
    const delays: number[] = [];
    const fn = vi.fn().mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce({ response: { status: 503 } }).mockResolvedValue("ok");
    const res = await withRetry(fn, { attempts: 3, baseDelayMs: 100, sleep: async (ms) => void delays.push(ms) });
    expect(res).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
  });

  it("does not retry permanent client errors", async () => {
    const fn = vi.fn().mockRejectedValue({ response: { status: 422 } });
    await expect(withRetry(fn, { attempts: 3, sleep: noSleep })).rejects.toEqual({ response: { status: 422 } });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("gives up after the last attempt", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("down"));
    await expect(withRetry(fn, { attempts: 3, sleep: noSleep })).rejects.toThrow("down");
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe("SerialQueue", () => {
  it("runs jobs in order and drains", async () => {
    const q = new SerialQueue();
    const order: number[] = [];
    q.push(async () => {
      await new Promise((r) => setTimeout(r, 5));
      order.push(1);
    });
    q.push(async () => {
      throw new Error("fails but does not block");
    }).catch(() => undefined);
    q.push(async () => void order.push(3));
    await q.drain();
    expect(order).toEqual([1, 3]);
  });
});

describe("parseTwinEvent", () => {
  it("accepts well-formed events and rejects garbage", () => {
    expect(parseTwinEvent('{"type":"panel.updated","ts":"t","data":{"id":1}}')?.type).toBe("panel.updated");
    expect(parseTwinEvent("not json")).toBeNull();
    expect(parseTwinEvent('{"type":1}')).toBeNull();
    expect(parseTwinEvent(new ArrayBuffer(1))).toBeNull();
  });
});
