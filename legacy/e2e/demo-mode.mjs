// E2E: the dashboard's "Демо-режим · 60 с" plays the whole scenario in real time:
// SCADA anomaly -> automatic mission -> drone flight (twin follows telemetry) -> defect card ->
// O&M work order -> PDF report -> summary. Every screen shows the ДЕМО-ДАННЫЕ label.
//
//   npm run test:e2e:demo        (needs the PostGIS container: docker compose start db)
//
// Ports: API :8011, dashboard :5182. Screenshots land in e2e/artifacts/demo-*.png.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "e2e", "artifacts");
const PORTS = { api: 8011, dashboard: 5182 };
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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
  procs.push(p);
}
const stopAll = () => procs.forEach((p) => { try { process.kill(-p.pid, "SIGTERM"); } catch {} });
async function assertPortFree(port) {
  try { await fetch(`http://127.0.0.1:${port}/`); } catch { return; }
  throw new Error(`port ${port} is already in use`);
}
async function waitHttp(url, ms = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if ((await fetch(url)).status < 500) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${url}`);
}

const step = (msg) => console.log(`- ${msg}`);
let failed = false;
fs.mkdirSync(OUT, { recursive: true });
process.on("exit", stopAll);

try {
  for (const port of Object.values(PORTS)) await assertPortFree(port);
  const py = path.join(ROOT, "services/api/.venv/bin/python");
  await new Promise((res, rej) =>
    spawn(py, ["-m", "app.seed", "--reset"], { cwd: path.join(ROOT, "services/api"), stdio: "ignore" }).on("exit", (c) => (c === 0 ? res() : rej(new Error(`seed exited ${c}`)))),
  );
  start("demo-api", py, ["-m", "uvicorn", "app.main:app", "--port", String(PORTS.api)], { cwd: path.join(ROOT, "services/api") });
  start("demo-dashboard", path.join(ROOT, "node_modules/.bin/vite"), ["--port", String(PORTS.dashboard), "--strictPort"], {
    cwd: path.join(ROOT, "apps/dashboard"), env: { VITE_PROXY_TARGET: `http://localhost:${PORTS.api}` },
  });
  await Promise.all([waitHttp(`http://127.0.0.1:${PORTS.api}/api/v1/health`), waitHttp(`http://localhost:${PORTS.dashboard}/`)]);
  step("services up (API, dashboard), demo data seeded");

  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.goto(`http://localhost:${PORTS.dashboard}/login`);
  await page.getByLabel("Эл. почта").fill("manager@solar-intelligence.demo");
  await page.getByLabel("Пароль", { exact: true }).fill(seedPassword());
  await page.getByRole("button", { name: "Войти" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.getByText("Генерация портфеля").waitFor({ timeout: 20_000 });
  if ((await page.getByText("ДЕМО-ДАННЫЕ").count()) < 2) throw new Error("ДЕМО-ДАННЫЕ label missing on the dashboard");
  await page.getByText("SCADA в реальном времени").waitFor();
  await page.screenshot({ path: path.join(OUT, "demo-dashboard.png") });
  step("dashboard: energy KPIs, map, SCADA stream, all labelled ДЕМО-ДАННЫЕ");

  const t0 = Date.now();
  await page.getByRole("button", { name: /Демо-режим/ }).click();
  await page.waitForURL(/\/plants\/\d+\/twin/);
  const overlay = page.getByRole("region", { name: "Демо-режим" });
  await overlay.getByText(/INV-C в 13:30/).waitFor({ timeout: 15_000 });
  step("demo: SCADA anomaly on INV-C, automatic mission created");
  await overlay.getByText(/Дрон облетает ряд/).waitFor({ timeout: 10_000 });
  await page.getByText("НОВЫЙ ДЕФЕКТ · ДЕМО").waitFor({ timeout: 30_000 });
  await page.screenshot({ path: path.join(OUT, "demo-flight-defect.png") });
  step("demo: drone flies row C, defect card slides in (PANEL-C06)");
  await overlay.getByText(/Заявка O&M назначена/).waitFor({ timeout: 25_000 });
  await overlay.getByText(/PDF-отчёт по инспекции сформирован/).waitFor({ timeout: 15_000 });
  await overlay.getByText("Если не устранить 30 дней").waitFor({ timeout: 15_000 });
  const secs = (Date.now() - t0) / 1000;
  await page.screenshot({ path: path.join(OUT, "demo-summary.png") });
  if (secs < 50 || secs > 75) throw new Error(`scenario took ${secs.toFixed(1)} s, expected about 60 s`);
  step(`demo: work order -> crew, PDF report, summary after ${secs.toFixed(1)} s`);

  await page.goto(`http://localhost:${PORTS.dashboard}/reports`);
  await page.getByText(/SIP-\d{8}-/).first().waitFor({ timeout: 15_000 });
  step("reports page lists the generated PDF");
  await browser.close();
} catch (e) {
  failed = true;
  console.error("E2E FAILED:", e.message);
} finally {
  stopAll();
}
console.log(failed ? "\nE2E (demo mode) failed (logs and screenshots in e2e/artifacts)" : "\nE2E (demo mode) passed");
process.exit(failed ? 1 : 0);
