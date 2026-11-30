// Who flies a planned mission. The drone simulator (/sim/) is the pilot whenever it is open; without it
// the dashboard twin flies the mission itself, so a manual mission never waits on a page nobody opened.
// Presence is a Web Lock held by every open drone-sim page (same origin, visible to all tabs).
import { useEffect, useState } from "react";

const SIM_LOCK = "si-drone-sim";
const DASHBOARD_LOCK = "si-dashboard-pilot";
const POLL_MS = 1500;

const locks = (): LockManager | undefined => (typeof navigator !== "undefined" ? navigator.locks : undefined);

/** Drone-sim: announce this page as the pilot for as long as it is open. */
export function holdDroneSimPresence(): () => void {
  const lm = locks();
  if (!lm) return () => undefined;
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  void lm.request(SIM_LOCK, { mode: "shared" }, () => held).catch(() => undefined);
  return release;
}

/**
 * Dashboard: true while this tab should fly missions itself (no drone simulator open, and no other
 * dashboard tab already piloting). Without the Web Locks API the dashboard stays an observer.
 */
export function useDashboardPilot(): boolean {
  const [pilot, setPilot] = useState(false);
  useEffect(() => {
    const lm = locks();
    if (!lm) return;
    let alive = true;
    let releaseOwn: (() => void) | null = null;
    const check = async () => {
      const state = await lm.query().catch(() => null);
      if (!alive || !state) return;
      const simOpen = (state.held ?? []).some((l) => l.name === SIM_LOCK);
      if (simOpen) {
        releaseOwn?.();
        releaseOwn = null;
        setPilot(false);
        return;
      }
      if (releaseOwn) return setPilot(true);
      await lm.request(DASHBOARD_LOCK, { ifAvailable: true }, (lock) => {
        if (!lock || !alive) return;
        setPilot(true);
        return new Promise<void>((r) => (releaseOwn = r));
      });
    };
    void check();
    const id = setInterval(() => void check(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
      releaseOwn?.();
    };
  }, []);
  return pilot;
}
