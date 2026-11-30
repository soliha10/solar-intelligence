// E2E: Dashboard plans a mission -> drone-sim receives it, takes off and flies -> captures -> AI
// (test double) -> defect + O&M task -> both apps update live without a reload.
// Two separate browser contexts, like two operators on two machines.
//
//   npm run test:e2e            (needs the PostGIS container: docker compose start db)
//
// Starts its own processes on spare ports: fake AI :8199, API :8010, dashboard :5180, drone-sim :5181.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "e2e", "artifacts");
const PORTS = { ai: 8199, api: 8010, dashboard: 5180, sim: 5181 };
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const MANAGER = "manager@solar-intelligence.demo";
const SIM = "drone-sim@solar-intelligence.demo";

// Demo seed password: env, then the project .env, then the API config default (test values only).
function seedPassword() {
  if (process.env.SEED_DEMO_PASSWORD) return process.env.SEED_DEMO_PASSWORD;
  const env = path.join(ROOT, ".env");
  const line = fs.existsSync(env) && fs.readFileSync(env, "utf8").split("\n").find((l) => l.startsWith("SEED_DEMO_PASSWORD="));
  if (line) return line.slice("SEED_DEMO_PASSWORD=".length).trim();
  const cfg = fs.readFileSync(path.join(ROOT, "services/api/app/core/config.py"), "utf8");
  return /seed_demo_password: str = "([^"]+)"/.exec(cfg)[1];
}

const procs = [];
function start(name, cmd, args, opts = {}) {
  const p = spawn(cmd, args, { cwd: opts.cwd ?? ROOT, env: { ...process.env, ...opts.env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const log = fs.createWriteStream(path.join(OUT, `${name}.log`));
  p.stdout.pipe(log);
  p.stderr.pipe(log);
  p.on("error", (e) => console.error(`[${name}] failed to start: ${e.message}`));
  procs.push(p);
  return p;
}
async function assertPortFree(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/`);
  } catch {
    return;
  }
  throw new Error(`port ${port} is already in use (a previous run still alive?)`);
}
function stopAll() {
  for (const p of procs) {
    try {
      process.kill(-p.pid, "SIGTERM");
    } catch {}
  }
}
async function waitHttp(url, ms = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${url}`);
}

let failed = false;
const step = (msg) => console.log(`- ${msg}`);

fs.mkdirSync(OUT, { recursive: true });
process.on("exit", stopAll);
process.on("SIGINT", () => {
  stopAll();
  process.exit(130);
});

try {
  for (const port of Object.values(PORTS)) await assertPortFree(port);
  const py = path.join(ROOT, "services/api/.venv/bin/python");
  start("fake-ai", "python3", ["e2e/fake_ai.py", String(PORTS.ai)]);
  const apiEnv = { AI_SERVICE_URL: `http://127.0.0.1:${PORTS.ai}`, CORS_ORIGINS: `http://localhost:${PORTS.dashboard},http://localhost:${PORTS.sim}` };
  // Fresh demo data + the drone-sim service account, then the API.
  await new Promise((res, rej) =>
    spawn(py, ["-m", "app.seed", "--reset"], { cwd: path.join(ROOT, "services/api"), env: { ...process.env, ...apiEnv }, stdio: "ignore" }).on("exit", (c) => (c === 0 ? res() : rej(new Error(`seed exited ${c}`)))),
  );
  start("api", py, ["-m", "uvicorn", "app.main:app", "--port", String(PORTS.api)], { cwd: path.join(ROOT, "services/api"), env: apiEnv });
  const viteEnv = { VITE_PROXY_TARGET: `http://localhost:${PORTS.api}` };
  start("dashboard", path.join(ROOT, "node_modules/.bin/vite"), [ "--port", String(PORTS.dashboard), "--strictPort"], { cwd: path.join(ROOT, "apps/dashboard"), env: viteEnv });
  start("drone-sim", path.join(ROOT, "node_modules/.bin/vite"), [ "--port", String(PORTS.sim), "--strictPort"], { cwd: path.join(ROOT, "apps/drone-sim"), env: viteEnv });
  await Promise.all([
    waitHttp(`http://127.0.0.1:${PORTS.ai}/health`),
    waitHttp(`http://127.0.0.1:${PORTS.api}/api/v1/health`),
    waitHttp(`http://localhost:${PORTS.dashboard}/`),
    waitHttp(`http://localhost:${PORTS.sim}/`),
  ]);
  step("services up (fake AI, API, dashboard, drone-sim)");

  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
  const password = seedPassword();
  const viewport = { width: 1600, height: 900 };

  // --- drone-sim (context 1) ------------------------------------------------------------
  const simCtx = await browser.newContext({ viewport });
  const sim = await simCtx.newPage();
  sim.on("pageerror", (e) => console.log("[drone-sim pageerror]", e.message));
  await sim.goto(`http://localhost:${PORTS.sim}/`);
  await sim.locator(`input[name="email"][value="${SIM}"]`).waitFor();
  await sim.fill('input[name="password"]', password);
  await sim.getByRole("button", { name: "Войти" }).click();
  await sim.getByTestId("link-state").filter({ hasText: "онлайн" }).waitFor({ timeout: 20_000 });
  await sim.getByTestId("hangar").waitFor();
  step("drone-sim online, DJI Dock 3 waiting for a mission");

  // --- dashboard (context 2) ------------------------------------------------------------
  const dashCtx = await browser.newContext({ viewport });
  const dash = await dashCtx.newPage();
  dash.on("pageerror", (e) => console.log("[dashboard pageerror]", e.message));
  await dash.goto(`http://localhost:${PORTS.dashboard}/login`);
  await dash.getByLabel("Эл. почта").fill(MANAGER);
  await dash.getByLabel("Пароль", { exact: true }).fill(password);
  await dash.getByRole("button", { name: "Войти" }).click();
  await dash.waitForURL((u) => !u.pathname.startsWith("/login"));
  await dash.goto(`http://localhost:${PORTS.dashboard}/twin`);
  const rows = dash.getByRole("group", { name: "Ряды для инспекции" }).getByRole("button");
  await rows.first().waitFor({ timeout: 30_000 });
  const n = await rows.count();
  for (let i = 1; i < n; i++) await rows.nth(i).click(); // keep only the first row
  await dash.getByRole("button", { name: /Отправить миссию \(1 ряд\)/ }).click();
  step("dashboard: mission planned for 1 row and sent to the drone");

  // --- drone-sim takes the mission and flies ------------------------------------------
  await sim.getByTestId("mission-status").filter({ hasText: "В полёте" }).waitFor({ timeout: 30_000 });
  step("drone-sim: mission.assigned received, take-off from the hangar");
  await sim.getByTestId("captures").waitFor({ timeout: 120_000 });
  step("drone-sim: first capture rendered and sent to the API");
  await sim.getByTestId("event-log").getByText(/ИИ: Перегрев/).waitFor({ timeout: 120_000 });
  await sim.screenshot({ path: path.join(OUT, "drone-sim.png") });
  step("drone-sim: AI defect event received back from the API");

  // --- dashboard updates live (no reload) ------------------------------------------------
  await dash.getByRole("tab", { name: "События" }).click();
  const events = dash.getByRole("list", { name: "События в реальном времени" });
  await events.getByText(/ИИ: Перегрев/i).waitFor({ timeout: 60_000 });
  await events.getByText(/Создана заявка O&M/).waitFor({ timeout: 60_000 });
  await dash.screenshot({ path: path.join(OUT, "dashboard.png") });
  step("dashboard: defect.created and task.created arrived live");

  // --- the new defect is in the dashboard's defect list --------------------------------
  await dash.goto(`http://localhost:${PORTS.dashboard}/defects`);
  await dash.getByText(/Перегрев/i).first().waitFor({ timeout: 20_000 });
  step("dashboard: the defect is listed on the Defects page");

  // Let the mission finish so the run leaves no flying drone behind.
  await sim.getByTestId("mission-status").filter({ hasText: "Завершена" }).waitFor({ timeout: 240_000 });
  await sim.screenshot({ path: path.join(OUT, "drone-sim-done.png") });
  step("drone-sim: mission completed and landed");

  // --- event-driven inspection: simulated SCADA reports an INV-B output drop ----------------
  const plantId = await dash.evaluate(() => Number(location.pathname.split("/")[2]) || null);
  await dash.goto(`http://localhost:${PORTS.dashboard}/twin`);
  await dash.getByRole("tab", { name: "События" }).waitFor({ timeout: 30_000 });
  const scada = spawn("python3", ["services/mock/scada_mock.py", "--plant", String(plantId ?? 1), "--inverter", "INV-B"], {
    cwd: ROOT, env: { ...process.env, API_URL: `http://127.0.0.1:${PORTS.api}`, SEED_DEMO_PASSWORD: password }, stdio: ["ignore", "pipe", "inherit"],
  });
  let scadaOut = "";
  scada.stdout.on("data", (d) => (scadaOut += d));
  const code = await new Promise((r) => scada.on("exit", r));
  if (code !== 0) throw new Error(`scada_mock exited ${code}`);
  step(`SCADA mock: ${scadaOut.trim()}`);
  await sim.getByTestId("mission-card").getByText("MSN-0002").waitFor({ timeout: 20_000 });
  await sim.getByTestId("mission-status").filter({ hasText: "В полёте" }).waitFor({ timeout: 30_000 });
  await dash.getByRole("tab", { name: "События" }).click();
  await dash.getByRole("list", { name: "События в реальном времени" }).getByText(/SCADA: INV-B/).waitFor({ timeout: 20_000 });
  await sim.screenshot({ path: path.join(OUT, "drone-sim-scada.png") });
  step("drone-sim: automatic mission over row B took off; dashboard shows the SCADA event");
  await browser.close();
} catch (e) {
  failed = true;
  console.error("E2E FAILED:", e.message);
} finally {
  stopAll();
}
console.log(failed ? "\nE2E failed (logs and screenshots in e2e/artifacts)" : "\nE2E passed");
process.exit(failed ? 1 : 0);
