// Storyboard scenario 3 (repair control) with the REAL YOLO26 models:
// drone-sim flies row C -> AI finds the hotspot on PANEL-C06 -> O&M work order done (simulated repair)
// -> the defect waits for verification -> dashboard: "re-inspect with drone" -> drone-sim flies the panel
// again -> the AI no longer sees it -> RESOLVED, before/after shown in the defect card.
//
//   npm run test:e2e:repair     (needs trained models in services/ai/models and `docker compose start db`)
//
// Ports: ai-service :8103, API :8013, dashboard :5184, drone-sim :5185. Screenshots: e2e/artifacts/repair-*.png
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "e2e", "artifacts");
const PORTS = { ai: 8103, api: 8013, dashboard: 5184, sim: 5185 };
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function seedPassword() {
  if (process.env.SEED_DEMO_PASSWORD) return process.env.SEED_DEMO_PASSWORD;
  const env = path.join(ROOT, ".env");
  const line = fs.existsSync(env) && fs.readFileSync(env, "utf8").split("\n").find((l) => l.startsWith("SEED_DEMO_PASSWORD="));
  if (line) return line.slice("SEED_DEMO_PASSWORD=".length).trim();
  return /seed_demo_password: str = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, "services/api/app/core/config.py"), "utf8"))[1];
}
const procs = [];
function start(name, cmd, args, opts = {}) {
  const p = spawn(cmd, args, { cwd: opts.cwd ?? ROOT, env: { ...process.env, ...opts.env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const log = fs.createWriteStream(path.join(OUT, `${name}.log`));
  p.stdout.pipe(log);
  p.stderr.pipe(log);
  procs.push(p);
}
const stopAll = () => procs.forEach((p) => { try { process.kill(-p.pid, "SIGTERM"); } catch {} });
async function waitHttp(url, ms = 90_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if ((await fetch(url)).status < 500) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${url}`);
}
let auth = {};
const api = (p, opts = {}) => fetch(`http://127.0.0.1:${PORTS.api}/api/v1${p}`, { ...opts, headers: { "Content-Type": "application/json", ...auth, ...opts.headers } }).then(async (r) => {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${p}: ${r.status} ${JSON.stringify(body)}`);
  return body;
});
const until = async (fn, ms, what) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 1000)); }
  throw new Error(`timeout: ${what}`);
};
const step = (m) => console.log(`- ${m}`);
let failed = false;
fs.mkdirSync(OUT, { recursive: true });
process.on("exit", stopAll);

try {
  const py = path.join(ROOT, "services/api/.venv/bin/python");
  spawnSync(py, ["-m", "app.seed", "--reset"], { cwd: path.join(ROOT, "services/api"), stdio: "ignore" });
  start("rc-ai", path.join(ROOT, "services/ai/.venv/bin/uvicorn"), ["inference.app:app", "--port", String(PORTS.ai)], { cwd: path.join(ROOT, "services/ai"), env: { AI_DEVICE: "cpu" } });
  start("rc-api", py, ["-m", "uvicorn", "app.main:app", "--port", String(PORTS.api)], { cwd: path.join(ROOT, "services/api"), env: { AI_SERVICE_URL: `http://127.0.0.1:${PORTS.ai}` } });
  const vite = path.join(ROOT, "node_modules/.bin/vite");
  start("rc-dashboard", vite, ["--port", String(PORTS.dashboard), "--strictPort"], { cwd: path.join(ROOT, "apps/dashboard"), env: { VITE_PROXY_TARGET: `http://localhost:${PORTS.api}` } });
  start("rc-drone-sim", vite, ["--port", String(PORTS.sim), "--strictPort"], { cwd: path.join(ROOT, "apps/drone-sim"), env: { VITE_PROXY_TARGET: `http://localhost:${PORTS.api}` } });
  await Promise.all([waitHttp(`http://127.0.0.1:${PORTS.ai}/health`), waitHttp(`http://127.0.0.1:${PORTS.api}/api/v1/health`), waitHttp(`http://localhost:${PORTS.dashboard}/`), waitHttp(`http://localhost:${PORTS.sim}/`)]);
  step("real ai-service, API, dashboard and drone-sim up");

  const password = seedPassword();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
  const sim = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  await sim.goto(`http://localhost:${PORTS.sim}/`);
  await sim.fill('input[name="password"]', password);
  await sim.getByRole("button", { name: "Войти" }).click();
  await sim.getByTestId("hangar").waitFor({ timeout: 30_000 });

  const login = async (email) => (await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })).access_token;
  const managerToken = await login("manager@solar-intelligence.demo");
  const omToken = await login("om@solar-intelligence.demo");
  auth = { Authorization: `Bearer ${managerToken}` };
  const plant = (await api("/plants?page_size=10&sort=name")).items.find((p) => p.name.startsWith("СЭС-1"));

  // 1. inspection of row C with the real model
  const m1 = await api("/missions", { method: "POST", body: JSON.stringify({ plant_id: plant.id, rows: ["C"] }) });
  await until(async () => (await api(`/missions/${m1.id}`)).status === "COMPLETED", 300_000, "row C mission");
  const defects = (await api(`/defects?plant_id=${plant.id}&detection_source=AI_MODEL&page_size=50`)).items;
  const d = defects.find((x) => x.panel_identifier === "PANEL-C06" && x.defect_type === "HOTSPOT");
  if (!d) throw new Error(`AI did not find the C06 hotspot: ${JSON.stringify(defects.map((x) => [x.panel_identifier, x.defect_type]))}`);
  step(`scenario 1: ${m1.code} found HOTSPOT on PANEL-C06 (уверенность ${d.confidence_score})`);

  // 2. the O&M crew does the work
  const detail = await api(`/defects/${d.id}`);
  const task = detail.tasks[0];
  const om = (await api("/users?role=OM_SPECIALIST")).find((u) => u.email.startsWith("om@"));
  await api(`/maintenance/${task.id}`, { method: "PATCH", body: JSON.stringify({ assigned_to: om.id }) });
  const asOm = { headers: { Authorization: `Bearer ${omToken}` } };
  await api(`/maintenance/${task.id}`, { method: "PATCH", body: JSON.stringify({ status: "IN_PROGRESS" }), ...asOm });
  await api(`/maintenance/${task.id}`, { method: "PATCH", body: JSON.stringify({ status: "COMPLETED", resolution_notes: "Модуль C06 заменён (демо)" }), ...asOm });
  const afterWork = await api(`/defects/${d.id}`);
  if (afterWork.status !== "UNDER_REVIEW") throw new Error(`expected UNDER_REVIEW after the work order, got ${afterWork.status}`);
  step("work order completed -> defect waits for verification (UNDER_REVIEW), panel repaired in the simulation");

  // 3. dashboard: defect card -> re-inspect with the drone
  const dash = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  dash.on("pageerror", (e) => console.log("[dashboard pageerror]", e.message));
  await dash.goto(`http://localhost:${PORTS.dashboard}/login`);
  await dash.getByLabel("Эл. почта").fill("manager@solar-intelligence.demo");
  await dash.getByLabel("Пароль", { exact: true }).fill(password);
  await dash.getByRole("button", { name: "Войти" }).click();
  await dash.waitForURL((u) => !u.pathname.startsWith("/login"));
  await dash.goto(`http://localhost:${PORTS.dashboard}/defects?defect=${d.id}`);
  const card = dash.getByTestId("repair-control");
  await card.waitFor({ timeout: 20_000 });
  await dash.screenshot({ path: path.join(OUT, "repair-1-awaiting.png") });
  await card.getByRole("button", { name: "Повторная проверка дроном" }).click();
  step("dashboard: 'Повторная проверка дроном' clicked");

  // 4. drone-sim flies the single panel, the platform decides
  const verified = await until(async () => { const x = await api(`/defects/${d.id}`); return x.repair?.result ? x : null; }, 180_000, "re-inspection result");
  step(`re-inspection ${verified.repair.mission_code}: result ${verified.repair.result}, status ${verified.status}`);
  if (verified.repair.result !== "CLEARED" || verified.status !== "RESOLVED") throw new Error("the repaired panel should be confirmed clean");
  await dash.reload();
  await card.getByText("устранение подтверждено").waitFor({ timeout: 20_000 });
  await card.locator('img[alt="После ремонта"]').waitFor({ timeout: 10_000 });
  await dash.waitForTimeout(1500);
  await card.screenshot({ path: path.join(OUT, "repair-2-before-after.png") });
  await dash.screenshot({ path: path.join(OUT, "repair-3-defect-card.png") });
  step("dashboard: before/after and 'устранение подтверждено' shown");
  await browser.close();
} catch (e) {
  failed = true;
  console.error("E2E FAILED:", e.message);
} finally {
  stopAll();
}
console.log(failed ? "\nE2E (repair control) failed" : "\nE2E (repair control) passed");
process.exit(failed ? 1 : 0);
