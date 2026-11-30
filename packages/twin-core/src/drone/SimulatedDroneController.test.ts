import { describe, expect, it } from "vitest";
import type { Waypoint } from "@si/contracts/twin";
import { SimulatedDroneController } from "./SimulatedDroneController";
import { makeWaypoints } from "./testFixtures";

const DT = 1 / 30;

/** Run until predicate or step budget; flushes microtasks so capture promises settle. */
async function runUntil(c: SimulatedDroneController, pred: () => boolean, maxSteps = 20000) {
  for (let i = 0; i < maxSteps && !pred(); i++) {
    c.step(DT);
    if (i % 10 === 0) await Promise.resolve();
  }
}

describe("SimulatedDroneController", () => {
  it("flies takeoff → inspections → land and awaits each capture", async () => {
    const reached: string[] = [];
    const captured: number[] = [];
    const pending: { resolve: (() => void) | null } = { resolve: null };
    const c = new SimulatedDroneController({
      waypoints: makeWaypoints(),
      speed: 4,
      onCapture: (wp) =>
        new Promise<void>((r) => {
          captured.push(wp.seq);
          pending.resolve = r;
        }),
    });
    c.on("waypoint_reached", (wp) => reached.push(wp.kind));
    let completed = false;
    c.on("completed", () => (completed = true));
    c.startMission();

    await runUntil(c, () => c.getTelemetry().phase === "CAPTURING");
    const pos = c.getTelemetry().position;
    // Hovering: position does not change while the capture is pending.
    for (let i = 0; i < 60; i++) c.step(DT);
    expect(c.getTelemetry().position).toEqual(pos);
    expect(c.getTelemetry().speed).toBe(0);
    expect(captured).toEqual([3]);

    // Settle all captures as they come.
    for (let k = 0; k < 3; k++) {
      pending.resolve?.();
      await Promise.resolve();
      c.step(DT); // leaves the hover once the capture promise settled
      await runUntil(c, () => c.getTelemetry().phase === "CAPTURING" || completed);
    }
    await runUntil(c, () => completed);
    expect(completed).toBe(true);
    expect(captured).toEqual([3, 4, 5]);
    expect(reached).toEqual(["HOME", "TAKEOFF", "TRANSIT", "INSPECT", "INSPECT", "INSPECT", "TRANSIT", "RETURN", "LAND"]);
    const t = c.getTelemetry();
    expect(t.progress).toBe(1);
    expect(t.etaSeconds).toBe(0);
    expect(t.scannedPanels).toBe(3);
    expect(t.altitude).toBeCloseTo(0, 5);
    expect(t.batteryPct).toBeLessThan(100);
  });

  it("arrives exactly at INSPECT waypoints (deterministic capture pose)", async () => {
    const wps = makeWaypoints();
    const poses: number[][] = [];
    const c = new SimulatedDroneController({
      waypoints: wps,
      speed: 4,
      onCapture: async () => {
        poses.push(c.getTelemetry().position);
      },
    });
    c.startMission();
    await runUntil(c, () => c.getTelemetry().phase === "COMPLETED");
    expect(poses).toEqual(wps.filter((w) => w.kind === "INSPECT").map((w) => w.position));
  });

  it("is deterministic for the same dt sequence", async () => {
    const trace = async () => {
      const c = new SimulatedDroneController({ waypoints: makeWaypoints(), speed: 5, onCapture: async () => undefined });
      c.startMission();
      const out: string[] = [];
      for (let i = 0; i < 600; i++) {
        out.push(c.step(DT).position.map((v) => v.toFixed(6)).join(","));
        if (i % 10 === 0) await Promise.resolve();
      }
      return out;
    };
    expect(await trace()).toEqual(await trace());
  });

  it("pause freezes and resume continues", async () => {
    const c = new SimulatedDroneController({ waypoints: makeWaypoints(), speed: 4 });
    c.startMission();
    for (let i = 0; i < 40; i++) c.step(DT);
    c.pauseMission();
    const before = c.getTelemetry();
    for (let i = 0; i < 100; i++) c.step(DT);
    expect(c.getTelemetry().position).toEqual(before.position);
    expect(c.getTelemetry().phase).toBe("PAUSED");
    c.resumeMission();
    for (let i = 0; i < 10; i++) c.step(DT);
    expect(c.getTelemetry().position).not.toEqual(before.position);
  });

  it("returnToHome skips remaining inspections and lands at home", async () => {
    const wps = makeWaypoints();
    const captured: Waypoint[] = [];
    const c = new SimulatedDroneController({ waypoints: wps, speed: 4, onCapture: async (wp) => void captured.push(wp) });
    let completed = false;
    c.on("completed", () => (completed = true));
    c.startMission();
    await runUntil(c, () => captured.length === 1);
    c.returnToHome();
    await runUntil(c, () => completed);
    expect(captured).toHaveLength(1);
    const home = wps[wps.length - 1].position;
    c.getTelemetry().position.forEach((v, i) => expect(v).toBeCloseTo(home[i], 5));
  });

  it("stop aborts and lands in place", async () => {
    const c = new SimulatedDroneController({ waypoints: makeWaypoints(), speed: 4 });
    let aborted = false;
    c.on("aborted", () => (aborted = true));
    c.startMission();
    await runUntil(c, () => c.getTelemetry().altitude > 5);
    const { position } = c.getTelemetry();
    c.stopMission();
    await runUntil(c, () => aborted);
    const t = c.getTelemetry();
    expect(t.phase).toBe("ABORTED");
    expect(t.altitude).toBeCloseTo(0, 5);
    expect(t.position[0]).toBeCloseTo(position[0], 5);
    expect(t.position[2]).toBeCloseTo(position[2], 5);
    expect(t.flying).toBe(false);
  });

  it("reports a decreasing ETA and increasing progress", () => {
    const c = new SimulatedDroneController({ waypoints: makeWaypoints(), speed: 4 });
    c.startMission();
    const a = c.getTelemetry();
    for (let i = 0; i < 90; i++) c.step(DT);
    const b = c.getTelemetry();
    expect(a.etaSeconds).toBeGreaterThan(b.etaSeconds);
    expect(b.progress).toBeGreaterThan(a.progress);
    expect(a.etaSeconds).toBeGreaterThan(0);
  });
});
