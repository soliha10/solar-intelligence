// Deterministic waypoint flight controller for the browser simulation (SIMULATED - no aircraft).
import type { Vec3, Waypoint } from "@si/contracts/twin";
import type { ControllerEventName, ControllerEvents, ControllerTelemetry, DroneController, FlightPhase } from "./DroneController";

export interface SimulatedControllerOptions {
  waypoints: Waypoint[];
  /** Cruise speed, m/s. */
  speed: number;
  /** Called at every INSPECT waypoint; the drone hovers until the promise settles. */
  onCapture?: (wp: Waypoint) => Promise<unknown>;
  /** Resume from this waypoint index (e.g. after a page reload). */
  startIndex?: number;
  startPosition?: Vec3;
  startBatteryPct?: number;
  startScanned?: number;
  /** m/s² */
  acceleration?: number;
  verticalSpeed?: number;
  /** % per second of flight */
  batteryDrainPerSec?: number;
  /** Estimated hover time per capture (ETA only). */
  captureSecondsEstimate?: number;
}

const ARRIVE_EPS = 0.02;

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class SimulatedDroneController implements DroneController {
  private readonly wps: Waypoint[];
  private readonly cruise: number;
  private readonly accel: number;
  private readonly vSpeed: number;
  private readonly drain: number;
  private readonly captureEstimate: number;
  private readonly onCapture?: (wp: Waypoint) => Promise<unknown>;
  private readonly listeners = new Map<ControllerEventName, Set<(p: never) => void>>();
  private readonly totalLength: number;

  private phase: FlightPhase = "IDLE";
  private phaseBeforePause: FlightPhase = "FLYING";
  private pos: Vec3;
  private target: number;
  private velocity = 0;
  private heading = 0;
  private battery: number;
  private scanned: number;
  private returning = false;
  private abortTarget: Vec3 | null = null;
  private captureDone = false;

  constructor(opts: SimulatedControllerOptions) {
    if (!opts.waypoints.length) throw new Error("Mission has no waypoints");
    this.wps = [...opts.waypoints].sort((a, b) => a.seq - b.seq);
    this.cruise = opts.speed;
    this.accel = opts.acceleration ?? 3;
    this.vSpeed = opts.verticalSpeed ?? Math.min(2.5, opts.speed);
    this.drain = opts.batteryDrainPerSec ?? 0.12;
    this.captureEstimate = opts.captureSecondsEstimate ?? 1.2;
    this.onCapture = opts.onCapture;
    this.target = Math.min(opts.startIndex ?? 0, this.wps.length - 1);
    this.pos = [...(opts.startPosition ?? this.wps[0].position)] as Vec3;
    this.battery = opts.startBatteryPct ?? 100;
    this.scanned = opts.startScanned ?? 0;
    this.totalLength = this.pathLength(0, this.wps[0].position);
  }

  // --- DroneController ----------------------------------------------------------------------------

  startMission(): void {
    if (this.phase !== "IDLE") return;
    this.phase = "FLYING";
  }

  pauseMission(): void {
    if (this.isTerminal() || this.phase === "PAUSED" || this.phase === "IDLE") return;
    this.phaseBeforePause = this.phase;
    this.phase = "PAUSED";
    this.velocity = 0;
  }

  resumeMission(): void {
    if (this.phase === "IDLE") return this.startMission();
    if (this.phase !== "PAUSED") return;
    this.phase = this.phaseBeforePause;
  }

  returnToHome(): void {
    if (this.isTerminal() || this.returning || this.abortTarget) return;
    this.returning = true;
    const ret = this.wps.findIndex((w) => w.kind === "RETURN");
    if (ret >= 0 && this.target < ret) this.target = ret;
    // While capturing, finish the capture first; advance() then routes to RETURN.
    if (this.phase === "PAUSED") {
      if (this.phaseBeforePause !== "CAPTURING") this.phaseBeforePause = "RETURNING";
    } else if (this.phase !== "CAPTURING") {
      this.phase = "RETURNING";
    }
  }

  stopMission(): void {
    if (this.isTerminal()) return;
    this.abortTarget = [this.pos[0], 0, this.pos[2]];
    this.phase = this.pos[1] <= ARRIVE_EPS ? "ABORTED" : "ABORTING";
    this.velocity = 0;
    if (this.phase === "ABORTED") this.emit("aborted", this.getTelemetry());
  }

  on<E extends ControllerEventName>(event: E, cb: (payload: ControllerEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    const set = this.listeners.get(event)!;
    set.add(cb as (p: never) => void);
    return () => set.delete(cb as (p: never) => void);
  }

  getTelemetry(): ControllerTelemetry {
    const wp = this.wps[this.target];
    const remaining = this.remainingLength();
    const remainingInspects = this.returning || this.abortTarget ? 0 : this.wps.slice(this.target).filter((w) => w.kind === "INSPECT").length;
    return {
      phase: this.phase,
      position: [...this.pos] as Vec3,
      headingDeg: this.heading,
      altitude: this.pos[1],
      speed: this.phase === "PAUSED" || this.phase === "CAPTURING" ? 0 : this.velocity,
      batteryPct: Math.round(this.battery * 10) / 10,
      targetIndex: this.target,
      waypointSeq: wp.seq,
      scannedPanels: this.scanned,
      progress: this.phase === "COMPLETED" ? 1 : Math.min(1, Math.max(0, 1 - remaining / Math.max(1e-6, this.totalLength))),
      etaSeconds: this.isTerminal() ? 0 : remaining / this.cruise + remainingInspects * this.captureEstimate,
      flying: this.pos[1] > ARRIVE_EPS && !this.isTerminal(),
    };
  }

  // --- Simulation ------------------------------------------------------------------------------------

  /** Advance the simulation by dt seconds (deterministic for a given dt sequence). */
  step(dt: number): ControllerTelemetry {
    if (dt <= 0 || this.phase === "IDLE" || this.phase === "PAUSED" || this.isTerminal()) return this.getTelemetry();

    if (this.phase === "CAPTURING") {
      this.battery = Math.max(0, this.battery - this.drain * dt);
      if (this.captureDone) this.advance();
      return this.getTelemetry();
    }

    const goal = this.abortTarget ?? this.wps[this.target].position;
    this.moveToward(goal, dt);
    this.battery = Math.max(0, this.battery - this.drain * dt);

    if (dist(this.pos, goal) <= ARRIVE_EPS) {
      this.pos = [...goal] as Vec3;
      this.velocity = 0;
      if (this.abortTarget) {
        this.phase = "ABORTED";
        this.emit("aborted", this.getTelemetry());
      } else {
        this.arrive(this.wps[this.target]);
      }
    }
    return this.getTelemetry();
  }

  private moveToward(goal: Vec3, dt: number) {
    const d: Vec3 = [goal[0] - this.pos[0], goal[1] - this.pos[1], goal[2] - this.pos[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-9) return;
    const horizontal = Math.hypot(d[0], d[2]);
    const maxSpeed = horizontal < Math.abs(d[1]) * 0.5 ? this.vSpeed : this.cruise; // vertical climbs/descents are slower
    const brake = Math.sqrt(2 * this.accel * len);
    this.velocity = Math.min(maxSpeed, this.velocity + this.accel * dt, brake);
    const stepLen = Math.min(len, Math.max(this.velocity * dt, ARRIVE_EPS / 2));
    this.pos = [this.pos[0] + (d[0] / len) * stepLen, this.pos[1] + (d[1] / len) * stepLen, this.pos[2] + (d[2] / len) * stepLen];
    if (horizontal > 0.05) {
      const deg = (Math.atan2(d[0], -d[2]) * 180) / Math.PI;
      this.heading = (deg + 360) % 360;
    }
  }

  private arrive(wp: Waypoint) {
    this.emit("waypoint_reached", wp);
    if (wp.kind === "INSPECT" && !this.returning) {
      this.phase = "CAPTURING";
      this.captureDone = false;
      this.emit("capture_requested", wp);
      const done = (ok: boolean) => {
        this.scanned += 1;
        this.captureDone = true;
        this.emit("capture_done", { waypoint: wp, ok });
      };
      if (this.onCapture) this.onCapture(wp).then(() => done(true), () => done(false));
      else done(true);
      return;
    }
    if (wp.kind === "LAND") {
      this.phase = "COMPLETED";
      this.emit("completed", this.getTelemetry());
      return;
    }
    this.advance();
  }

  private advance() {
    this.captureDone = false;
    let next = this.target + 1;
    if (this.returning) {
      // Skip any remaining inspection waypoints when returning home.
      while (next < this.wps.length && !["RETURN", "LAND"].includes(this.wps[next].kind)) next++;
    }
    if (next >= this.wps.length) {
      this.phase = "COMPLETED";
      this.emit("completed", this.getTelemetry());
      return;
    }
    this.target = next;
    this.phase = this.returning ? "RETURNING" : "FLYING";
  }

  private pathLength(fromIndex: number, start: Vec3): number {
    let total = 0;
    let prev = start;
    for (let i = fromIndex; i < this.wps.length; i++) {
      if (this.returning && i > this.target && !["RETURN", "LAND"].includes(this.wps[i].kind)) continue;
      total += dist(prev, this.wps[i].position);
      prev = this.wps[i].position;
    }
    return total;
  }

  private remainingLength(): number {
    if (this.abortTarget) return dist(this.pos, this.abortTarget);
    if (this.phase === "COMPLETED") return 0;
    return this.pathLength(this.target, this.pos);
  }

  private isTerminal() {
    return this.phase === "COMPLETED" || this.phase === "ABORTED";
  }

  private emit<E extends ControllerEventName>(event: E, payload: ControllerEvents[E]) {
    this.listeners.get(event)?.forEach((cb) => (cb as (p: ControllerEvents[E]) => void)(payload));
  }
}
