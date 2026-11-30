// Mutable runtime shared between the R3F scene and the mission runner without React re-renders.
import type { Vec3, Waypoint } from "@si/contracts/twin";

export interface DronePose {
  position: Vec3;
  headingDeg: number;
  flying: boolean;
}

export interface CaptureShot {
  rgb: Blob;
  thermal: Blob;
  panelBbox: [number, number, number, number];
  meta: Record<string, unknown>;
}

export type CaptureFn = (wp: Waypoint) => Promise<CaptureShot>;

export const runtime: { pose: DronePose; capture: CaptureFn | null } = {
  pose: { position: [0, 0, 0], headingDeg: 0, flying: false },
  capture: null,
};

export function setDronePose(pose: Partial<DronePose>) {
  Object.assign(runtime.pose, pose);
}

export function registerCapture(fn: CaptureFn | null) {
  runtime.capture = fn;
}
