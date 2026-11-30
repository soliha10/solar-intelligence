// Phase 4 acceptance: the drone simulator flies a mission over СЭС-1 with the REAL YOLO26 models behind
// the API (no test double). Defects must appear automatically; afterwards the model output is compared
// with the simulated ground truth per class (services/api/scripts/twin_agreement.py).
//
//   npm run test:e2e:ai            ROWS=A,B,C,D,E,F npm run test:e2e:ai   (default: block A)
//
// Ports: ai-service :8102, API :8012, drone-sim :5183. Needs services/ai/models/{rgb,thermal}/best.pt.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "e2e", "artifacts");
const PORTS = { ai: 8102, api: 8012, sim: 5183 };
const ROWS = (process.env.ROWS ?? "A").split(",");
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
const api = (p, opts = {}) => fetch(`http://127.0.0.1:${PORTS.api}/api/v1${p}`, opts).then(async (r) => {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${p}: ${r.status} ${JSON.stringify(body)}`);
  return body;
});
const step = (m) => console.log(`- ${m}`);
let failed = false;
fs.mkdirSync(OUT, { recursive: true });
process.on("exit", stopAll);

try {
  for (const port of Object.values(PORTS)) {
    try { await fetch(`http://127.0.0.1:${port}/`); throw new Error(`port ${port} busy`); } catch (e) { if (String(e.message).includes("busy")) throw e; }
  }
  const py = path.join(ROOT, "services/api/.venv/bin/python");
  spawnSync(py, ["-m", "app.seed", "--reset"], { cwd: path.join(ROOT, "services/api"), stdio: "ignore" });
  start("ai-real", path.join(ROOT, "services/ai/.venv/bin/uvicorn"), ["inference.app:app", "--port", String(PORTS.ai)], { cwd: path.join(ROOT, "services/ai"), env: { AI_DEVICE: "cpu" } });
  start("ai-api", py, ["-m", "uvicorn", "app.main:app", "--port", String(PORTS.api)], { cwd: path.join(ROOT, "services/api"), env: { AI_SERVICE_URL: `http://127.0.0.1:${PORTS.ai}` } });
  start("ai-drone-sim", path.join(ROOT, "node_modules/.bin/vite"), ["--port", String(PORTS.sim), "--strictPort"], { cwd: path.join(ROOT, "apps/drone-sim"), env: { VITE_PROXY_TARGET: `http://localhost:${PORTS.api}` } });
  await Promise.all([waitHttp(`http://127.0.0.1:${PORTS.ai}/health`), waitHttp(`http://127.0.0.1:${PORTS.api}/api/v1/health`), waitHttp(`http://localhost:${PORTS.sim}/`)]);
  const health = await (await fetch(`http://127.0.0.1:${PORTS.ai}/health`)).json();
  if (!health.models?.rgb?.available || !health.models?.thermal?.available) throw new Error(`models not available: ${JSON.stringify(health)}`);
  step("real ai-service (YOLO26 rgb + thermal), API and drone-sim up");

  const password = seedPassword();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
  const sim = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  sim.on("pageerror", (e) => console.log("[drone-sim pageerror]", e.message));
  await sim.goto(`http://localhost:${PORTS.sim}/`);
  await sim.fill('input[name="password"]', password);
  await sim.getByRole("button", { name: "Войти" }).click();
  await sim.getByTestId("hangar").waitFor({ timeout: 30_000 });

  const { access_token } = await api("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "manager@solar-intelligence.demo", password }) });
  const auth = { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" };
  const plants = await api("/plants?page_size=10&sort=name", { headers: auth });
  const plant = plants.items.find((p) => p.name.startsWith("СЭС-1"));
  const mission = await api("/missions", { method: "POST", headers: auth, body: JSON.stringify({ plant_id: plant.id, rows: ROWS }) });
  step(`mission ${mission.code} over rows ${ROWS.join(",")} of ${plant.name} (${mission.total_panels} panels)`);

  await sim.getByTestId("mission-status").filter({ hasText: "Завершена" }).waitFor({ timeout: 900_000 });
  await sim.screenshot({ path: path.join(OUT, "ai-mission-drone-sim.png") });
  const done = await api(`/missions/${mission.id}`, { headers: auth });
  step(`mission completed: ${done.scanned_panels} panels scanned, ${done.defects_found} AI defects`);
  if (done.defects_found < 1) throw new Error("no defect was detected by the real models");
  const agreementPath = path.join(ROOT, "services/ai/models/twin_agreement.json");
  const r = spawnSync(py, ["-m", "scripts.twin_agreement", "--mission-id", String(mission.id), "--out", agreementPath], { cwd: path.join(ROOT, "services/api"), encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  const a = JSON.parse(r.stdout);
  step(`agreement: ${a.panels_exact_match}/${a.panels} panels exactly match the simulated ground truth`);
  for (const [c, s] of Object.entries(a.per_class)) console.log(`    ${c}: TP ${s.tp} FP ${s.fp} FN ${s.fn}`);
  await browser.close();
} catch (e) {
  failed = true;
  console.error("E2E FAILED:", e.message);
} finally {
  stopAll();
}
console.log(failed ? "\nE2E (real AI mission) failed" : "\nE2E (real AI mission) passed");
process.exit(failed ? 1 : 0);
