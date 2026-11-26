import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { MissionRunner } from "@/drone/missionRunner";
import { setDronePose } from "@/drone/runtime";
import { useTwinStore } from "@/store/twinStore";
import type { Vec3 } from "@/types/twin";

const ACTIVE = ["RUNNING", "PAUSED", "RETURNING"];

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

  useFrame((_, dt) => runner.current?.step(dt));
  return null;
}
