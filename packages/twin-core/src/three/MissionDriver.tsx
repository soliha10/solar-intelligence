import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { startBackgroundClock } from "@si/twin-core/drone/backgroundClock";
import { MissionRunner } from "@si/twin-core/drone/missionRunner";
import { setDronePose } from "@si/twin-core/drone/runtime";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { Vec3 } from "@si/contracts/twin";

const ACTIVE = ["RUNNING", "PAUSED", "RETURNING"];
/** Longest simulation step after a pause in rendering (keeps waypoint arrival exact). */
const MAX_STEP_S = 0.25;
/** Without a rendered frame for this long, the worker clock drives the simulation (hidden tab). */
const STALL_MS = 150;

/** Creates a MissionRunner for the active mission and advances it every frame. */
export function MissionDriver({ home }: { home: Vec3 }) {
  const mission = useTwinStore((s) => s.mission);
  const runner = useRef<MissionRunner | null>(null);
  const status = mission?.status;
  const missionId = mission?.id;
  const hasWaypoints = (mission?.waypoints.length ?? 0) > 0;

  // Create / dispose the runner when the active mission changes.
  useEffect(() => {
    if (!mission || !hasWaypoints || !ACTIVE.includes(mission.status)) return;
    if (mission.flown_by_server) return; // demo scenario: the server flies it, never fly it twice
    if (runner.current?.missionId === mission.id) return;
    runner.current?.dispose();
    runner.current = new MissionRunner(mission, home);
    // The status may already be RUNNING when waypoints arrive (the WS event can beat the HTTP
    // response), so apply it immediately instead of waiting for the next status change.
    runner.current.syncStatus(mission.status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missionId, hasWaypoints, status === undefined ? false : ACTIVE.includes(status), home]);

  // Backend status is authoritative: forward every change to the controller.
  useEffect(() => {
    if (runner.current && status && runner.current.missionId === missionId) runner.current.syncStatus(status);
  }, [status, missionId]);

  useEffect(
    () => () => {
      runner.current?.dispose();
      runner.current = null;
    },
    [],
  );

  // Park the drone on the pad when no mission is flying.
  useEffect(() => {
    if (!runner.current) setDronePose({ position: home, headingDeg: 0, flying: false });
  }, [home, missionId]);

  // Rendering drives the simulation while the tab is visible; the worker clock takes over when the
  // browser stops rendering (hidden tab), so the flight never stalls or jumps between panels.
  const lastStep = useRef(performance.now());
  const background = useRef(false);
  useFrame((_, dt) => {
    background.current = false;
    lastStep.current = performance.now();
    runner.current?.step(Math.min(dt, MAX_STEP_S));
  });
  useEffect(
    () =>
      startBackgroundClock(() => {
        const now = performance.now();
        const gap = now - lastStep.current;
        if (!background.current && gap < STALL_MS) return; // frames are rendering: nothing to do
        background.current = true;
        lastStep.current = now;
        runner.current?.step(Math.min(gap / 1000, MAX_STEP_S));
      }),
    [],
  );
  return null;
}
