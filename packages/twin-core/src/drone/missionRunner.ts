// Ties a backend mission to a SimulatedDroneController: backend status drives the controller,
// captures are rendered and uploaded, telemetry is reported. Pure TS (no React) for testability.
import { toast } from "sonner";
import { L } from "@si/twin-core/i18n";
import { missionsApi } from "@si/twin-core/services/twinApi";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { MissionDetail, MissionStatus, Telemetry, Vec3, Waypoint } from "@si/contracts/twin";
import { SerialQueue, uploadCapture } from "./capture";
import type { ControllerTelemetry } from "./DroneController";
import { runtime, setDronePose } from "./runtime";
import { SimulatedDroneController } from "./SimulatedDroneController";

const TELEMETRY_INTERVAL_S = 1;
const UI_INTERVAL_S = 0.25;

export class MissionRunner {
  readonly missionId: number;
  readonly controller: SimulatedDroneController;
  private readonly uploads = new SerialQueue();
  private readonly objectUrls: string[] = [];
  private sinceTelemetry = 0;
  private sinceUi = 0;
  private lastStatus: MissionStatus | null = null;
  private finished = false;

  constructor(mission: MissionDetail, home: Vec3) {
    this.missionId = mission.id;
    const waypoints = [...mission.waypoints].sort((a, b) => a.seq - b.seq);
    const resumeIndex = Math.max(0, waypoints.findIndex((w) => w.seq === mission.current_waypoint_seq));
    const resuming = mission.telemetry !== null && resumeIndex > 0;
    this.controller = new SimulatedDroneController({
      waypoints,
      speed: mission.speed,
      startIndex: resuming ? resumeIndex : 0,
      startPosition: resuming ? mission.telemetry!.position : waypoints[0]?.position ?? home,
      startBatteryPct: mission.telemetry?.battery_pct ?? 100,
      startScanned: mission.scanned_panels,
      onCapture: (wp) => this.capture(wp),
    });
    this.controller.on("completed", () => void this.complete());
    this.controller.on("aborted", () => {
      this.finished = true;
      this.pushTelemetry(this.controller.getTelemetry());
    });
  }

  /** Apply the authoritative backend status to the local controller. */
  syncStatus(status: MissionStatus) {
    if (status === this.lastStatus) return;
    const prev = this.lastStatus;
    this.lastStatus = status;
    switch (status) {
      case "RUNNING":
        if (prev === "PAUSED") this.controller.resumeMission();
        else this.controller.startMission();
        break;
      case "PAUSED":
        this.controller.pauseMission();
        break;
      case "RETURNING":
        if (prev === "PAUSED" || prev === null) this.controller.resumeMission();
        this.controller.returnToHome();
        break;
      case "ABORTED":
      case "FAILED":
        this.controller.stopMission();
        break;
      default:
        break;
    }
  }

  step(dt: number) {
    const t = this.controller.step(Math.min(dt, 0.1));
    setDronePose({ position: t.position, headingDeg: t.headingDeg, flying: t.flying });
    this.sinceUi += dt;
    this.sinceTelemetry += dt;
    if (this.sinceUi >= UI_INTERVAL_S) {
      this.sinceUi = 0;
      const store = useTwinStore.getState();
      store.setLocal({ phase: t.phase, progress: t.progress, etaSeconds: t.etaSeconds });
      store.setTelemetry(toTelemetry(t));
    }
    if (this.sinceTelemetry >= TELEMETRY_INTERVAL_S && !this.finished && t.phase !== "IDLE" && t.phase !== "PAUSED") {
      this.sinceTelemetry = 0;
      this.pushTelemetry(t);
    }
  }

  dispose() {
    this.objectUrls.forEach((u) => URL.revokeObjectURL(u));
  }

  private pushTelemetry(t: ControllerTelemetry) {
    missionsApi.telemetry(this.missionId, toTelemetry(t)).catch(() => undefined);
  }

  /** Render both passes (drone hovers meanwhile); the upload runs in a serial background queue. */
  private async capture(wp: Waypoint): Promise<void> {
    const store = useTwinStore.getState();
    const panel = wp.panel_id !== null ? store.panels[wp.panel_id] : undefined;
    const panelCode = wp.panel_code ?? panel?.code ?? `WP-${wp.seq}`;
    if (!runtime.capture) throw new Error("Drone camera not ready");
    const shot = await runtime.capture(wp);
    const rgbUrl = URL.createObjectURL(shot.rgb);
    const thermalUrl = URL.createObjectURL(shot.thermal);
    this.objectUrls.push(rgbUrl, thermalUrl);
    store.upsertCapture({
      waypointId: wp.id,
      panelId: wp.panel_id,
      panelCode,
      status: "uploading",
      rgbUrl,
      thermalUrl,
      panelBbox: shot.panelBbox,
      attempts: 0,
    });
    store.setWaypointStatus(wp.id, "REACHED");
    void this.uploads.push(async () => {
      try {
        const result = await uploadCapture(this.missionId, wp.id, shot, {
          onAttempt: (attempt) => useTwinStore.getState().upsertCapture({ waypointId: wp.id, attempts: attempt }),
        });
        useTwinStore.getState().applyCaptureResult(result);
      } catch (e) {
        const msg = apiErrorMessage(e, "Upload failed");
        useTwinStore.getState().upsertCapture({ waypointId: wp.id, status: "failed", error: msg });
        useTwinStore.getState().setWaypointStatus(wp.id, "FAILED");
        toast.error(L({ ru: `Кадр ${panelCode} не обработан: ${msg}`, uz: `${panelCode} kadri qayta ishlanmadi: ${msg}`, en: `Capture ${panelCode} could not be processed: ${msg}` }));
      }
    });
  }

  private async complete() {
    if (this.finished) return;
    this.finished = true;
    const t = this.controller.getTelemetry();
    this.pushTelemetry(t);
    await this.uploads.drain(); // make sure every capture reached the backend before completing
    try {
      const mission = await missionsApi.action(this.missionId, "complete");
      useTwinStore.getState().setMission(mission);
      toast.success(L({ ru: `Миссия ${mission.code} завершена - проверено панелей: ${mission.scanned_panels}`, uz: `${mission.code} missiyasi yakunlandi - tekshirilgan panellar: ${mission.scanned_panels}`, en: `Mission ${mission.code} completed - ${mission.scanned_panels} panels scanned` }));
    } catch (e) {
      toast.error(L({ ru: "Не удалось завершить миссию: ", uz: "Missiyani yakunlab bo'lmadi: ", en: "Could not complete mission: " }) + apiErrorMessage(e));
    }
  }
}

export function toTelemetry(t: ControllerTelemetry): Telemetry {
  return {
    waypoint_seq: t.waypointSeq,
    position: t.position.map((v) => Math.round(v * 1000) / 1000) as Vec3,
    heading_deg: Math.round(t.headingDeg * 10) / 10,
    altitude: Math.round(t.altitude * 100) / 100,
    speed: Math.round(t.speed * 100) / 100,
    battery_pct: t.batteryPct,
    scanned_panels: t.scannedPanels,
  };
}
