// The in-browser backend: the REST contract of the former FastAPI service (/api/v1/*) and its event
// channels (plants/{id}, missions/{id}, drone-sim), running on plain JS state. Hosted in a
// SharedWorker (worker.ts) so every tab of the origin talks to one instance; tests use it directly.
import type { TokenResponse } from "@si/contracts/api";
import type { Telemetry } from "@si/contracts/twin";
import { CATALOG } from "./catalog";
import { Ctx, FILE_PREFIX, type FileStore, type QueuedEvent } from "./context";
import { detectCapture, SIM_MODELS, UPLOAD_PROVIDER } from "./detector";
import { catalog, trainedMetrics, trainedModels } from "./fixtures";
import { DEMO_LOGIN, DEMO_PASSWORD, DEMO_USERS, resetOperational, seedDemoPlants, seedUsers } from "./seed";
import {
  getPlant,
  imageRead,
  inspectionDetail,
  inspectionRead,
  missionDetail,
  missionRead,
  reportRead,
  taskRead,
  userRead,
} from "./serialize";
import { reportAnomaly, plantAnalytics, portfolio, scadaSeries } from "./svc/analytics";
import { listCaptures, processCapture, reinspect } from "./svc/captures";
import { deleteImage, uploadImage } from "./svc/images";
import { applyAction, createMission, getMission, parseMissionCreate, parseTelemetry, recordTelemetry } from "./svc/missions";
import * as rec from "./svc/records";
import { DemoScenario } from "./svc/scenario";
import { ACTIVE_MISSION, listPanels, logActivity, panelDetail, twinRead } from "./svc/twin";
import { emptyState, STATE_VERSION, type State, type UserRow } from "./types";
import {
  can,
  conflict,
  forbidden,
  HttpError,
  intParam,
  invalid,
  nextId,
  notFound,
  nowIso,
  paging,
  randomToken,
  sortAndPage,
  strParam,
  validationError,
  type Action,
  type Params,
} from "./util";

/** Multipart body: FormData is not structured-cloneable, so the client sends its entries. */
export interface FormBody {
  __form: true;
  entries: [string, string | Blob, string | undefined][];
}

export interface MockRequest {
  method: string;
  /** Path below /api/v1, e.g. "/plants/1/twin". */
  path: string;
  query?: Params;
  body?: unknown;
  token?: string | null;
}

export interface MockResponse {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

export interface ServerOptions {
  state?: State | null;
  files: FileStore;
  fonts?: () => Promise<{ regular: ArrayBuffer; bold: ArrayBuffer } | null>;
  /** >1 plays the 2-minute demo scenario faster (tests). */
  scenarioSpeed?: number;
  /** Called after every change of the state (the host persists it). */
  onChange?: () => void;
}

type Handler = (ctx: Ctx, m: string[], req: MockRequest) => unknown | Promise<unknown>;
interface Route {
  method: string;
  pattern: RegExp;
  auth: boolean | Action;
  handler: Handler;
  status?: number;
}

const isForm = (b: unknown): b is FormBody => !!b && typeof b === "object" && (b as FormBody).__form === true;
const formField = (b: unknown, name: string) => (isForm(b) ? b.entries.find(([k]) => k === name) : undefined);
const formText = (b: unknown, name: string) => {
  const v = formField(b, name)?.[1];
  return typeof v === "string" ? v : undefined;
};
const formFile = (b: unknown, name: string) => {
  const v = formField(b, name)?.[1];
  return v instanceof Blob ? v : undefined;
};
const missing = (loc: string) => validationError([{ loc: ["body", loc], msg: "Field required" }]);

export class MockServer {
  readonly db: State;
  readonly files: FileStore;
  private readonly listeners = new Set<(events: QueuedEvent[]) => void>();
  private readonly routes: Route[] = [];
  readonly scenario: DemoScenario;

  constructor(private readonly opts: ServerOptions) {
    const loaded = opts.state && opts.state.version === STATE_VERSION ? opts.state : null;
    this.db = loaded ?? emptyState();
    this.files = opts.files;
    this.scenario = new DemoScenario({ ctx: (user) => this.ctx(user), changed: () => this.changed() }, opts.scenarioSpeed ?? 1);
    if (!loaded) this.seed();
    else this.recover();
    this.register();
  }

  private ctx(user: UserRow | null) {
    return new Ctx(this.db, this.files, user, (events) => this.listeners.forEach((l) => l(events)), this.opts.fonts ?? (async () => null));
  }

  private changed() {
    this.opts.onChange?.();
  }

  private seed() {
    seedUsers(this.db);
    const ctx = this.ctx(this.db.users.find((u) => u.role === "ADMIN") ?? null);
    seedDemoPlants(ctx);
    this.changed();
  }

  /** After a reload: a demo-scenario flight cannot continue, abort it like a server restart would. */
  private recover() {
    seedUsers(this.db);
    const ctx = this.ctx(null);
    for (const m of this.db.missions.filter((x) => x.flown_by_server && ACTIVE_MISSION.includes(x.status))) applyAction(ctx, m.id, "stop");
    ctx.commit();
  }

  /** Subscribe to every published event batch (the host routes them to channels). */
  onEvents(listener: (events: QueuedEvent[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  userForToken(token: string | null | undefined): UserRow | null {
    if (!token) return null;
    const session = this.db.sessions.find((s) => s.token === token);
    const user = session ? this.db.users.find((u) => u.id === session.user_id) : undefined;
    return user && user.is_active ? user : null;
  }

  /** WebSocket handshake equivalent: 200, 401 (no/invalid token) or 403 (drone-sim needs mission:run). */
  authorizeChannel(channel: string, token: string | null | undefined): number {
    const user = this.userForToken(token);
    if (!user) return 401;
    if (channel === "drone-sim" && !can(user.role, "mission:run")) return 403;
    return /^(plants\/\d+|missions\/\d+|drone-sim)$/.test(channel) ? 200 : 404;
  }

  async handle(req: MockRequest): Promise<MockResponse> {
    const path = req.path.replace(/\/+$/, "") || "/";
    const method = req.method.toUpperCase();
    const candidates = this.routes.filter((r) => r.pattern.test(path));
    const route = candidates.find((r) => r.method === method);
    if (!route) return candidates.length ? { status: 405, data: { detail: "Method Not Allowed" } } : { status: 404, data: { detail: "Not Found" } };
    const ctx = this.ctx(null);
    try {
      if (route.auth) {
        const user = this.userForToken(req.token);
        if (!user) throw new HttpError(401, "Требуется авторизация");
        if (typeof route.auth === "string" && !can(user.role, route.auth)) throw forbidden();
        ctx.user = user;
      }
      const match = route.pattern.exec(path)!.slice(1).map(decodeURIComponent);
      const data = await route.handler(ctx, match, { ...req, query: req.query ?? {} });
      ctx.commit();
      if (method !== "GET") this.changed();
      if (data instanceof Blob) return { status: 200, data, headers: { "content-type": data.type || "application/octet-stream" } };
      return { status: route.status ?? (data === undefined ? 204 : 200), data: data ?? null };
    } catch (e) {
      ctx.rollback();
      if (e instanceof HttpError) return { status: e.status, data: { detail: e.detail } };
      console.error("[mock-server]", method, path, e);
      return { status: 500, data: { detail: "Внутренняя ошибка демо-сервера" } };
    }
  }

  private on(method: string, path: string, auth: boolean | Action, handler: Handler, status?: number) {
    const pattern = new RegExp("^" + path.replace(/:\w+\*/g, "(.+)").replace(/:\w+/g, "([^/]+)") + "$");
    this.routes.push({ method, pattern, auth, handler, status });
  }

  private register() {
    const id = (m: string[], i = 0) => {
      const n = Number(m[i]);
      if (!Number.isInteger(n)) throw validationError([{ loc: ["path", "id"], msg: "Input should be a valid integer" }]);
      return n;
    };
    const q = (r: MockRequest) => r.query ?? {};

    this.on("GET", "/health", false, () => ({ status: "ok", backend: "browser-mock" }));

    // --- Auth and users -----------------------------------------------------------------------------
    this.on("POST", "/auth/login", false, (ctx, _m, r) => {
      const b = (r.body ?? {}) as { email?: string; password?: string };
      if (!b.email || !b.password) throw validationError([{ loc: ["body", "email"], msg: "Field required" }]);
      const login = b.email.trim().toLowerCase();
      const email = login === DEMO_LOGIN ? DEMO_USERS[0][1] : login;
      const user = ctx.db.users.find((u) => u.email.toLowerCase() === email);
      if (!user || user.password !== b.password || !user.is_active) throw new HttpError(401, "Неверный логин или пароль");
      const token = randomToken();
      ctx.db.sessions.push({ token, user_id: user.id, created_at: nowIso() });
      // Keep the session list short: the newest 50 sessions per user.
      const own = ctx.db.sessions.filter((s) => s.user_id === user.id);
      if (own.length > 50) ctx.db.sessions = ctx.db.sessions.filter((s) => s.user_id !== user.id || own.slice(-50).includes(s));
      return { access_token: token, token_type: "bearer", expires_in: 8 * 3600 } satisfies TokenResponse;
    });
    this.on("GET", "/auth/me", true, (ctx) => userRead(ctx.requireUser()));
    this.on("POST", "/auth/logout", true, (ctx, _m, r) => {
      ctx.db.sessions = ctx.db.sessions.filter((s) => s.token !== r.token);
    });
    this.on("GET", "/users", true, (ctx, _m, r) => {
      const role = strParam(q(r), "role");
      return ctx.db.users
        .filter((u) => u.is_active && (!role || u.role === role))
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
        .map(userRead);
    });
    this.on(
      "POST",
      "/users",
      "user:manage",
      (ctx, _m, r) => {
        const b = (r.body ?? {}) as { full_name?: string; email?: string; password?: string; role?: UserRow["role"] };
        if (!b.full_name || b.full_name.length < 2) throw missing("full_name");
        if (!b.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) throw missing("email");
        if (!b.password || b.password.length < 10) throw validationError([{ loc: ["body", "password"], msg: "String should have at least 10 characters" }]);
        if (!b.role || !["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR", "DIAGNOSTIC_ENGINEER", "OM_SPECIALIST"].includes(b.role)) throw missing("role");
        if (ctx.db.users.some((u) => u.email.toLowerCase() === b.email!.toLowerCase())) throw conflict("Пользователь с таким email уже существует");
        const user: UserRow = { id: nextId(ctx.db, "users"), full_name: b.full_name, email: b.email.toLowerCase(), role: b.role, is_active: true, password: b.password, created_at: nowIso() };
        ctx.db.users.push(user);
        logActivity(ctx, "USER", user.id, "created", { role: user.role });
        return userRead(user);
      },
      201,
    );
    this.on("GET", "/meta", true, () => ({
      defect_categories: Object.entries(CATALOG).map(([value, c]) => ({ value, label: c.label, modality: c.modality })),
      diagnostics_provider: { name: UPLOAD_PROVIDER.name, version: UPLOAD_PROVIDER.version, is_simulated: UPLOAD_PROVIDER.is_simulated, disclaimer: UPLOAD_PROVIDER.disclaimer },
      permissions: Object.fromEntries(
        Object.entries({
          "plant:write": 0, "plant:delete": 0, "inspection:write": 0, "image:upload": 0, "diagnostics:run": 0, "defect:write": 0,
          "task:create": 0, "task:manage": 0, "task:work": 0, "report:generate": 0, "user:manage": 0, "mission:run": 0,
        }).map(([a]) => [a, (["ADMIN", "DIAGNOSTIC_ENGINEER", "DRONE_OPERATOR", "OM_SPECIALIST", "PLANT_MANAGER"] as const).filter((role) => can(role, a as Action))]),
      ),
    }));

    // --- Plants and twin ------------------------------------------------------------------------------
    this.on("GET", "/plants", true, (ctx, _m, r) => rec.listPlants(ctx, q(r)));
    this.on("POST", "/plants", "plant:write", (ctx, _m, r) => rec.plantDetail(ctx, rec.createPlant(ctx, r.body).id), 201);
    this.on("GET", "/plants/:id", true, (ctx, m) => rec.plantDetail(ctx, id(m)));
    this.on("PATCH", "/plants/:id", "plant:write", (ctx, m, r) => rec.plantDetail(ctx, rec.updatePlant(ctx, id(m), r.body).id));
    this.on("DELETE", "/plants/:id", "plant:delete", async (ctx, m) => {
      await rec.deletePlant(ctx, id(m));
    });
    this.on("GET", "/plants/:id/defects", true, (ctx, m, r) => {
      getPlant(ctx, id(m));
      return rec.listDefects(ctx, { ...q(r), plant_id: m[0], search: undefined });
    });
    this.on("GET", "/plants/:id/map", true, (ctx, m, r) => rec.plantMap(ctx, id(m), q(r)));
    this.on("GET", "/plants/:id/twin", true, (ctx, m) => twinRead(ctx, id(m)));
    this.on("GET", "/plants/:id/panels", true, (ctx, m) => {
      getPlant(ctx, id(m));
      return listPanels(ctx, id(m));
    });
    this.on("GET", "/panels/:id", true, (ctx, m) => panelDetail(ctx, id(m)));

    // --- Inspections, images, diagnostics, reports -------------------------------------------------------
    this.on("GET", "/inspections", true, (ctx, _m, r) => {
      const page = rec.listInspections(ctx, q(r));
      return { ...page, items: page.items.map((i) => inspectionRead(ctx, i)) };
    });
    this.on("POST", "/inspections", "inspection:write", (ctx, _m, r) => inspectionDetail(ctx, rec.createInspection(ctx, r.body)), 201);
    this.on("GET", "/inspections/:id", true, (ctx, m) => inspectionDetail(ctx, rec.getInspection(ctx, id(m))));
    this.on("PATCH", "/inspections/:id", "inspection:write", (ctx, m, r) => inspectionDetail(ctx, rec.updateInspection(ctx, id(m), r.body)));
    this.on("POST", "/inspections/:id/start", "inspection:write", (ctx, m) => inspectionDetail(ctx, rec.transitionInspection(ctx, id(m), "start")));
    this.on("POST", "/inspections/:id/complete", "inspection:write", (ctx, m) => inspectionDetail(ctx, rec.transitionInspection(ctx, id(m), "complete")));
    this.on(
      "POST",
      "/inspections/:id/images",
      "image:upload",
      async (ctx, m, r) => {
        const inspection = rec.getInspection(ctx, id(m));
        const type = formText(r.body, "image_type");
        if (type !== "RGB" && type !== "THERMAL") throw missing("image_type");
        const files = isForm(r.body) ? r.body.entries.filter(([k, v]) => k === "files" && v instanceof Blob) : [];
        if (!files.length) throw invalid("Файлы не переданы");
        if (files.length > 20) throw invalid("Не более 20 файлов за один запрос");
        const out = [];
        for (const [, file, name] of files) out.push(imageRead(await uploadImage(ctx, inspection, file as Blob, name ?? (file as File).name, type)));
        return out;
      },
      201,
    );
    this.on("GET", "/inspections/:id/images", true, (ctx, m) => rec.imagesOf(ctx, id(m)));
    this.on("DELETE", "/images/:id", "image:upload", async (ctx, m) => {
      await deleteImage(ctx, id(m));
    });
    this.on("POST", "/inspections/:id/diagnostics", "diagnostics:run", (ctx, m) => rec.runDiagnostics(ctx, id(m)), 201);
    this.on("GET", "/inspections/:id/diagnostics", true, (ctx, m) => rec.diagnosticsStatus(ctx, id(m)));
    this.on("POST", "/inspections/:id/reports", "report:generate", async (ctx, m) => reportRead(ctx, await rec.generateReport(ctx, id(m))), 201);
    this.on("GET", "/reports", true, (ctx, _m, r) => rec.listReports(ctx, q(r)));
    this.on("GET", "/reports/:id/download", true, async (ctx, m) => {
      const report = rec.getReport(ctx, id(m));
      const blob = await ctx.files.get(report.file_key);
      if (!blob) throw notFound("File");
      return new Blob([blob], { type: "application/pdf" });
    });

    // --- Defects, maintenance, map ----------------------------------------------------------------------
    this.on("GET", "/defects", true, (ctx, _m, r) => rec.listDefects(ctx, q(r)));
    this.on("POST", "/defects", "defect:write", (ctx, _m, r) => rec.defectDetail(ctx, rec.createManualDefect(ctx, r.body).id), 201);
    this.on("GET", "/defects/:id", true, (ctx, m) => rec.defectDetail(ctx, id(m)));
    this.on("PATCH", "/defects/:id", "defect:write", (ctx, m, r) => rec.defectDetail(ctx, rec.updateDefect(ctx, id(m), r.body).id));
    this.on("POST", "/defects/:id/reinspect", "mission:run", (ctx, m) => missionDetail(ctx, reinspect(ctx, id(m))), 201);
    this.on("GET", "/maintenance", true, (ctx, _m, r) => rec.listTasks(ctx, q(r)));
    this.on("POST", "/maintenance", "task:create", (ctx, _m, r) => taskRead(ctx, rec.createTask(ctx, r.body)), 201);
    this.on("GET", "/maintenance/:id", true, (ctx, m) => taskRead(ctx, rec.getTask(ctx, id(m))));
    this.on("PATCH", "/maintenance/:id", true, (ctx, m, r) => taskRead(ctx, rec.updateTask(ctx, id(m), r.body)));
    this.on("GET", "/map/defects", true, (ctx, _m, r) => rec.mapDefects(ctx, { ...q(r), detection_source: undefined, search: undefined }));
    this.on("GET", "/dashboard/overview", true, (ctx) => rec.overview(ctx));
    this.on("GET", "/dashboard/inspection-trends", true, (ctx, _m, r) => rec.inspectionTrends(ctx, q(r)));
    this.on("GET", "/dashboard/defect-statistics", true, (ctx, _m, r) => rec.defectStatistics(ctx, q(r)));
    this.on("GET", "/activity", true, (ctx, _m, r) => rec.listActivity(ctx, q(r)));

    // --- Missions and captures ----------------------------------------------------------------------------
    this.on("GET", "/missions", true, (ctx, _m, r) => {
      const params = q(r);
      const plantId = intParam(params, "plant_id");
      const status = strParam(params, "status");
      const rows = ctx.db.missions.filter((x) => (!plantId || x.plant_id === plantId) && (!status || x.status === status));
      const page = sortAndPage(rows, paging(params), { created_at: (x) => x.created_at, status: (x) => x.status }, "-created_at");
      return { ...page, items: page.items.map((x) => missionRead(ctx, x)) };
    });
    this.on("POST", "/missions", "mission:run", (ctx, _m, r) => missionDetail(ctx, createMission(ctx, parseMissionCreate(r.body))), 201);
    this.on("GET", "/missions/:id", true, (ctx, m) => missionDetail(ctx, getMission(ctx, id(m))));
    this.on("POST", "/missions/:id/telemetry", "mission:run", (ctx, m, r) => {
      recordTelemetry(ctx, id(m), parseTelemetry(r.body) as Telemetry);
    });
    this.on("POST", "/missions/:id/captures", "mission:run", (ctx, m, r) => {
      const waypoint = Number(formText(r.body, "waypoint_id"));
      const bbox = formText(r.body, "panel_bbox");
      const rgb = formFile(r.body, "rgb");
      const thermal = formFile(r.body, "thermal");
      if (!Number.isInteger(waypoint)) throw missing("waypoint_id");
      if (!bbox) throw missing("panel_bbox");
      if (!rgb) throw missing("rgb");
      if (!thermal) throw missing("thermal");
      const metaRaw = formText(r.body, "meta");
      let meta: Record<string, unknown> | null = null;
      if (metaRaw) {
        try {
          meta = JSON.parse(metaRaw) as Record<string, unknown>;
        } catch {
          throw invalid("meta должно быть корректным JSON");
        }
      }
      return processCapture(ctx, id(m), { waypoint_id: waypoint, panel_bbox: bbox, rgb, thermal, meta });
    });
    // Declared after /telemetry and /captures so those paths are not taken by :action.
    this.on("POST", "/missions/:id/:action", "mission:run", (ctx, m) => missionDetail(ctx, applyAction(ctx, id(m), m[1])));
    this.on("GET", "/captures", true, (ctx, _m, r) => listCaptures(ctx, q(r)));
    this.on("GET", "/files/:key*", false, async (ctx, m) => {
      const blob = await ctx.files.get(m[0]);
      if (!blob) throw notFound("File");
      return blob;
    });

    // --- AI: simulated detector in the browser; the trained YOLO26 models are an offline record -----------
    this.on("GET", "/ai/status", true, () => ({
      reachable: true,
      simulated: true,
      detail: "Браузерная версия: обнаружения выдаёт симулированный детектор по смоделированной разметке цифрового двойника; модели YOLO26 не запускаются.",
      health: { status: "ok", detectors: Object.values(SIM_MODELS).map((x) => `${x.name} v${x.version}`) },
      url: "browser",
    }));
    this.on("GET", "/ai/models", true, () =>
      (["rgb", "thermal"] as const).map((modality) => {
        const info = trainedModels[modality];
        return {
          name: info.name,
          modality,
          version: info.version,
          classes: info.classes,
          imgsz: info.imgsz,
          trained_at: info.trained_at,
          dataset: info.dataset,
          epochs: info.epochs,
          device: info.device,
          synthetic: true,
          license: info.license,
          available: false,
          loaded: false,
          browser_detector: `${SIM_MODELS[modality].name} v${SIM_MODELS[modality].version}`,
        };
      }),
    );
    this.on("GET", "/ai/metrics", true, () => ({ rgb: trainedMetrics.rgb, thermal: trainedMetrics.thermal }));
    this.on("POST", "/ai/detect", "diagnostics:run", (ctx, _m, r) => {
      // Ad-hoc detection without a panel: nothing to derive from, so the simulated detector finds nothing.
      const modality = formText(r.body, "modality");
      if (modality !== "rgb" && modality !== "thermal") throw missing("modality");
      const panel = ctx.db.panels[0];
      const empty = { ...panel, sim_condition: { defects: [] } };
      return detectCapture(empty, modality, [0, 0, 640, 640], [640, 640]);
    });

    // --- Demo: reset, analytics, SCADA, 2 min scenario -------------------------------------------------------
    this.on("POST", "/demo/reset", "user:manage", async (ctx) => {
      if (this.scenario.status().running) throw conflict("Демо-сценарий уже запущен");
      resetOperational(ctx.db);
      await ctx.files.clear();
      seedDemoPlants(ctx);
      return { plant_id: ctx.db.plants[0].id };
    });
    this.on("GET", "/analytics/portfolio", true, (ctx) => portfolio(ctx));
    this.on("GET", "/analytics/plants/:id", true, (ctx, m) => plantAnalytics(ctx, id(m)));
    this.on("GET", "/scada/series", true, (ctx, _m, r) => {
      const plantId = intParam(q(r), "plant_id");
      if (plantId === undefined) throw validationError([{ loc: ["query", "plant_id"], msg: "Field required" }]);
      return scadaSeries(ctx, plantId, strParam(q(r), "day"));
    });
    this.on("GET", "/crews", true, () => catalog.crews);
    this.on(
      "POST",
      "/scada/anomaly",
      "mission:run",
      (ctx, _m, r) => {
        const b = (r.body ?? {}) as { plant_id?: number; inverter?: string; expected_kw?: number; actual_kw?: number; observed_at?: string };
        if (!Number.isInteger(b.plant_id)) throw missing("plant_id");
        const plant = getPlant(ctx, b.plant_id!);
        const [drop, mission] = reportAnomaly(ctx, plant, {
          inverter: String(b.inverter ?? ""),
          expected_kw: Number(b.expected_kw),
          actual_kw: Number(b.actual_kw),
          observed_at: String(b.observed_at ?? nowIso()),
        });
        return { drop_pct: drop, mission: missionDetail(ctx, mission) };
      },
      201,
    );
    this.on("POST", "/demo/scenario", "task:manage", (ctx) => this.scenario.start(ctx), 202);
    this.on("GET", "/demo/scenario", true, () => this.scenario.status());
  }
}

export { DEMO_PASSWORD, FILE_PREFIX };
