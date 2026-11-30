import type { Vec3, Waypoint } from "@si/contracts/twin";

export type FlightPhase =
  | "IDLE"
  | "FLYING"
  | "CAPTURING"
  | "PAUSED"
  | "RETURNING"
  | "ABORTING"
  | "COMPLETED"
  | "ABORTED";

export interface ControllerTelemetry {
  phase: FlightPhase;
  position: Vec3;
  /** Degrees clockwise from −Z ("north" in the scene). */
  headingDeg: number;
  altitude: number;
  speed: number;
  batteryPct: number;
  /** Index into the waypoint list of the current target. */
  targetIndex: number;
  /** `seq` of the current target waypoint. */
  waypointSeq: number;
  scannedPanels: number;
  progress: number; // 0..1
  etaSeconds: number;
  flying: boolean;
}

export interface ControllerEvents {
  waypoint_reached: Waypoint;
  capture_requested: Waypoint;
  capture_done: { waypoint: Waypoint; ok: boolean };
  completed: ControllerTelemetry;
  aborted: ControllerTelemetry;
}

export type ControllerEventName = keyof ControllerEvents;

/**
 * Abstraction over a drone. The MVP uses SimulatedDroneController (browser simulation);
 * a future adapter (e.g. PX4 via MAVLink, see MavlinkDroneController) implements the same interface.
 */
export interface DroneController {
  startMission(): void;
  pauseMission(): void;
  resumeMission(): void;
  stopMission(): void;
  returnToHome(): void;
  getTelemetry(): ControllerTelemetry;
  on<E extends ControllerEventName>(event: E, cb: (payload: ControllerEvents[E]) => void): () => void;
}
