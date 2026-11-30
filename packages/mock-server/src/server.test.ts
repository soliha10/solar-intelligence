import { readFileSync } from "node:fs";
import path from "node:path";
import type { DefectDetail, MaintenanceTask, Report } from "@si/contracts/api";
import type { CaptureResult, MissionDetail, TwinData } from "@si/contracts/twin";
import { EVENT_CHANNELS } from "@si/contracts/twin";
import { MemoryFileStore } from "./context";
import { DEMO_PASSWORD } from "./seed";
import { MockServer, type FormBody, type MockRequest } from "./server";

const FONTS = path.resolve(__dirname, "../../../apps/dashboard/public/fonts");

/** Smallest JPEG header the image probe accepts: SOI + SOF0 (640 x 640) + EOI. */
function jpeg(): Blob {
  const bytes = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x80, 0x02, 0x80, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9];
  return new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
}

function setup(scenarioSpeed = 1) {
  const files = new MemoryFileStore();
  const fonts = async () => ({ regular: readFileSync(path.join(FONTS, "DejaVuSans.ttf")).buffer as ArrayBuffer, bold: readFileSync(path.join(FONTS, "DejaVuSans-Bold.ttf")).buffer as ArrayBuffer });
  const server = new MockServer({ files, fonts, scenarioSpeed });
  const events: { channels: string[]; type: string; data: Record<string, unknown> }[] = [];
  server.onEvents((batch) => batch.forEach((e) => events.push({ channels: e.channels, type: e.message.type, data: e.message.data as Record<string, unknown> })));
  const call = async <T,>(method: string, p: string, token: string | null, body?: unknown, query?: Record<string, string>) => {
    const res = await server.handle({ method, path: p, token, body, query } satisfies MockRequest);
    if (res.status >= 400) throw new Error(`${method} ${p} -> ${res.status} ${JSON.stringify(res.data)}`);
    return res.data as T;
  };
  const login = async (email: string) => (await call<{ access_token: string }>("POST", "/auth/login", null, { email, password: DEMO_PASSWORD })).access_token;
  return { server, files, events, call, login };
}

/** Fly a planned mission like apps/drone-sim does: start, one capture per INSPECT waypoint, complete. */
async function fly(t: ReturnType<typeof setup>, token: string, missionId: number) {
  await t.call("POST", `/missions/${missionId}/start`, token);
  const mission = await t.call<MissionDetail>("GET", `/missions/${missionId}`, token);
  const results: CaptureResult[] = [];
  for (const wp of mission.waypoints.filter((w) => w.kind === "INSPECT")) {
    const form: FormBody = {
      __form: true,
      entries: [
        ["waypoint_id", String(wp.id), undefined],
        ["rgb", jpeg(), `wp${wp.id}_rgb.jpg`],
        ["thermal", jpeg(), `wp${wp.id}_thermal.jpg`],
        ["panel_bbox", "173,71,467,569", undefined],
      ],
    };
    results.push(await t.call<CaptureResult>("POST", `/missions/${missionId}/captures`, token, form));
  }
  await t.call("POST", `/missions/${missionId}/complete`, token);
  return results;
}

describe("seed", () => {
  it("creates the demo accounts, three plants with twins and the DEMO history", async () => {
    const t = setup();
    expect(t.server.db.users.map((u) => u.email)).toContain("drone-sim@solar-intelligence.demo");
    expect(t.server.db.plants).toHaveLength(3);
    expect(t.server.db.panels).toHaveLength(72 + 40 + 50);
    expect(t.server.db.inspections).toHaveLength(36);
    const token = await t.login("admin@solar-intelligence.demo");
    const twin = await t.call<TwinData>("GET", "/plants/1/twin", token);
    expect(twin.panels.find((p) => p.code === "PANEL-C06")?.sim_condition.defects[0].type).toBe("HOTSPOT");
    expect(twin.defects?.every((d) => d.detection_source === "DEMO" && d.confidence_score === null)).toBe(true);
  });

  it("rejects a wrong password and requests without a token", async () => {
    const t = setup();
    const res = await t.server.handle({ method: "POST", path: "/auth/login", body: { email: "admin@solar-intelligence.demo", password: "nope" } });
    expect(res.status).toBe(401);
    expect((await t.server.handle({ method: "GET", path: "/plants" })).status).toBe(401);
    expect(t.server.authorizeChannel("drone-sim", await t.login("om@solar-intelligence.demo"))).toBe(403);
  });
});

describe("mission -> captures -> defects", () => {
  it("plans a mission for the drone simulator, detects the simulated ground truth and opens work orders", async () => {
    const t = setup();
    const manager = await t.login("manager@solar-intelligence.demo");
    const drone = await t.login("drone-sim@solar-intelligence.demo");
    const planned = await t.call<MissionDetail>("POST", "/missions", manager, { plant_id: 1, rows: ["C"] });
    expect(planned.status).toBe("PLANNED");
    expect(planned.waypoints.filter((w) => w.kind === "INSPECT")).toHaveLength(12);
    expect(t.events.find((e) => e.type === "mission.assigned")?.channels).toEqual(["plants/1", "drone-sim"]);

    const results = await fly(t, drone, planned.id);
    const c06 = results.find((r) => r.panel_code === "PANEL-C06")!;
    expect(c06.status).toBe("PROCESSED");
    expect(c06.detections).toHaveLength(1);
    expect(c06.detections[0]).toMatchObject({ defect_type: "HOTSPOT", severity: "CRITICAL", image_type: "THERMAL" });
    expect(c06.detections[0].confidence).toBeGreaterThan(0.5);
    expect(c06.rgb_url).toMatch(/^\/api\/v1\/files\//);

    const created = t.events.filter((e) => e.type === "defect.created").map((e) => e.data.panel_code);
    expect(created).toContain("PANEL-C06");
    const task = t.events.find((e) => e.type === "task.created" && e.data.panel_code === "PANEL-C06")!;
    expect(task.data.priority).toBe("URGENT");

    const done = await t.call<MissionDetail>("GET", `/missions/${planned.id}`, manager);
    expect(done).toMatchObject({ status: "COMPLETED", scanned_panels: 12 });
    const twin = await t.call<TwinData>("GET", "/plants/1/twin", manager);
    expect(twin.panels.find((p) => p.code === "PANEL-C06")?.condition).toBe("CRITICAL");

    // The capture is stored and can be downloaded (the page turns it into an object URL).
    const file = await t.server.handle({ method: "GET", path: c06.thermal_url.replace("/api/v1", "") });
    expect(file.data).toBeInstanceOf(Blob);

    // Re-uploading a processed waypoint is idempotent (even after the mission completed).
    const before = t.server.db.defects.length;
    const form: FormBody = {
      __form: true,
      entries: [
        ["waypoint_id", String(c06.waypoint_id), undefined],
        ["rgb", jpeg(), "rgb.jpg"],
        ["thermal", jpeg(), "thermal.jpg"],
        ["panel_bbox", "173,71,467,569", undefined],
      ],
    };
    const replay = await t.call<CaptureResult>("POST", `/missions/${planned.id}/captures`, drone, form);
    expect(replay.capture_id).toBe(c06.capture_id);
    expect(t.server.db.defects.length).toBe(before);
  });

  it("generates the mission PDF report", async () => {
    const t = setup();
    const manager = await t.login("manager@solar-intelligence.demo");
    const planned = await t.call<MissionDetail>("POST", "/missions", manager, { plant_id: 1, rows: ["C"] });
    await fly(t, manager, planned.id);
    const inspectionId = (await t.call<MissionDetail>("GET", `/missions/${planned.id}`, manager)).inspection_id!;
    const report = await t.call<Report>("POST", `/inspections/${inspectionId}/reports`, manager);
    expect(report.report_number).toMatch(/^SIP-\d{8}-\d{5}-01$/);
    const pdf = await t.server.handle({ method: "GET", path: `/reports/${report.id}/download`, token: manager });
    const bytes = new Uint8Array(await (pdf.data as Blob).arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});

describe("repair control", () => {
  async function c06Defect(t: ReturnType<typeof setup>, manager: string) {
    const planned = await t.call<MissionDetail>("POST", "/missions", manager, { plant_id: 1, rows: ["C"] });
    await fly(t, manager, planned.id);
    return t.server.db.defects.find((d) => d.panel_identifier === "PANEL-C06" && d.detection_source === "AI_MODEL")!;
  }

  it("task completed -> UNDER_REVIEW -> drone re-inspection -> CLEARED with before/after", async () => {
    const t = setup();
    const manager = await t.login("manager@solar-intelligence.demo");
    const defect = await c06Defect(t, manager);
    const task = t.server.db.tasks.find((x) => x.defect_id === defect.id)!;
    const om = t.server.db.users.find((u) => u.role === "OM_SPECIALIST")!;
    await t.call<MaintenanceTask>("PATCH", `/maintenance/${task.id}`, manager, { assigned_to: om.id });
    await t.call<MaintenanceTask>("PATCH", `/maintenance/${task.id}`, manager, { status: "IN_PROGRESS" });
    expect((await t.call<DefectDetail>("GET", `/defects/${defect.id}`, manager)).status).toBe("IN_REPAIR");
    await t.call<MaintenanceTask>("PATCH", `/maintenance/${task.id}`, manager, { resolution_notes: "Модуль заменён", status: "COMPLETED" });

    let detail = await t.call<DefectDetail>("GET", `/defects/${defect.id}`, manager);
    expect(detail.status).toBe("UNDER_REVIEW");
    expect(detail.repair).toMatchObject({ result: null, can_reinspect: true });
    expect(t.server.db.panels.find((p) => p.code === "PANEL-C06")!.sim_condition.defects).toHaveLength(0);

    const mission = await t.call<MissionDetail>("POST", `/defects/${defect.id}/reinspect`, manager);
    expect(mission.purpose).toBe("REINSPECTION");
    expect(mission.waypoints.filter((w) => w.kind === "INSPECT").map((w) => w.panel_code)).toEqual(["PANEL-C06"]);
    await fly(t, manager, mission.id);

    detail = await t.call<DefectDetail>("GET", `/defects/${defect.id}`, manager);
    expect(detail.status).toBe("RESOLVED");
    expect(detail.repair).toMatchObject({ result: "CLEARED", mission_code: mission.code, can_reinspect: false });
    expect(detail.repair?.before_url).toMatch(/^\/api\/v1\/files\//);
    expect(detail.repair?.after_url).toMatch(/^\/api\/v1\/files\//);
    expect(t.events.find((e) => e.type === "defect.verified")?.data).toMatchObject({ result: "CLEARED", status: "RESOLVED" });
    expectContractChannels(t.events);
  });

  it("re-inspection without a repair -> PERSISTS, IN_REPAIR and a rework order", async () => {
    const t = setup();
    const manager = await t.login("manager@solar-intelligence.demo");
    const defect = await c06Defect(t, manager);
    const mission = await t.call<MissionDetail>("POST", `/defects/${defect.id}/reinspect`, manager);
    await fly(t, manager, mission.id);
    const detail = await t.call<DefectDetail>("GET", `/defects/${defect.id}`, manager);
    expect(detail.status).toBe("IN_REPAIR");
    expect(detail.repair?.result).toBe("PERSISTS");
    expect(t.server.db.tasks.some((x) => x.defect_id === defect.id && x.title.includes("доработка"))).toBe(true);
    // The repeated finding is the verification result, not a new defect.
    expect(t.server.db.defects.filter((d) => d.panel_identifier === "PANEL-C06" && d.detection_source === "AI_MODEL")).toHaveLength(1);
  });
});

/** Every event uses a known type and only the channels listed in packages/contracts (EVENT_CHANNELS). */
function expectContractChannels(events: { channels: string[]; type: string }[]) {
  for (const e of events) {
    const allowed = EVENT_CHANNELS[e.type as keyof typeof EVENT_CHANNELS];
    expect(allowed, e.type).toBeDefined();
    const kinds = e.channels.map((c) => (c === "drone-sim" ? "drone-sim" : c.startsWith("plants/") ? "plant" : "mission"));
    for (const k of kinds) expect(allowed, `${e.type} on ${k}`).toContain(k);
  }
}

describe("demo scenario", () => {
  it("plays SCADA anomaly -> flight -> DEMO defect -> crew -> report (accelerated)", async () => {
    const t = setup(200);
    const manager = await t.login("manager@solar-intelligence.demo");
    const started = await t.call<{ running: boolean; steps: unknown[] }>("POST", "/demo/scenario", manager);
    expect(started.running).toBe(true);
    expect(started.steps).toHaveLength(8);
    for (let i = 0; i < 100 && t.server.scenario.status().running; i++) await new Promise((r) => setTimeout(r, 50));
    const status = t.server.scenario.status() as { running: boolean; error: string | null; result: Record<string, unknown> };
    expect(status.error).toBeNull();
    expect(status.running).toBe(false);
    expect(status.result.report_number).toBeTruthy();
    expect((status.result.defects as { panel_code: string }[]).map((d) => d.panel_code)).toContain("PANEL-C06");
    const steps = t.events.filter((e) => e.type === "demo.step").map((e) => e.data as { step: string; t: number; duration_s: number });
    expect(steps.map((e) => e.step)).toEqual(["scada", "anomaly", "mission", "flight", "landed", "task", "report", "done"]);
    // About two minutes, every step held long enough to read, the flight about half a minute.
    expect(steps[0].duration_s).toBe(120);
    steps.slice(1).forEach((s, i) => expect(s.t - steps[i].t).toBeGreaterThanOrEqual(10));
    expect(steps[4].t - steps[3].t).toBeGreaterThanOrEqual(30);
    const telemetry = t.events.filter((e) => e.type === "mission.telemetry").map((e) => e.data as { speed: number; scanned_panels: number });
    expect(telemetry.length).toBeGreaterThan(50);
    // The drone hovers over the panel with the finding (several samples at speed 0 mid-route).
    expect(telemetry.filter((x) => x.speed === 0 && x.scanned_panels > 0 && x.scanned_panels < 12).length).toBeGreaterThanOrEqual(10);
    expectContractChannels(t.events);
    // The drone simulator is never told about the server-flown mission.
    expect(t.events.filter((e) => e.type === "mission.assigned").every((e) => !e.channels.includes("drone-sim"))).toBe(true);
  });
});
