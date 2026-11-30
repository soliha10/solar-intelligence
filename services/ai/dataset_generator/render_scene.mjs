// Render the YOLO dataset from the drone simulator's own three.js scene (apps/drone-sim/dataset.html)
// in headless Chrome. Labels are computed in the page by projecting each defect's ground-truth UV box
// through the capture camera, so train images and simulator captures share one domain.
//
//   node services/ai/dataset_generator/render_scene.mjs --seed 42 --out data/synthetic \
//        --rgb-train 1500 --rgb-val 300 --thermal-train 1000 --thermal-val 200
//
// Sample i is identical on every run (mulberry32). RGB uses samples [0, rgbTrain) / [rgbTrain, +rgbVal);
// thermal uses [0, thermalTrain) / [rgbTrain, +thermalVal) (val samples are never in train).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const SEED = Number(arg("seed", 42));
const OUT = path.resolve(ROOT, arg("out", "data/synthetic"));
const N = { rgbTrain: +arg("rgb-train", 1500), rgbVal: +arg("rgb-val", 300), thTrain: +arg("thermal-train", 1000), thVal: +arg("thermal-val", 200) };
const PORT = +arg("port", 5186);
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const NAMES = { rgb: ["soiling", "bird_droppings", "partial_shading", "glass_crack"], thermal: ["hotspot", "uneven_heating"] };

if (N.thTrain > N.rgbTrain || N.thVal > N.rgbVal) throw new Error("thermal counts must not exceed rgb counts");
for (const m of ["rgb", "thermal"]) {
  fs.rmSync(path.join(OUT, m), { recursive: true, force: true });
  for (const s of ["train", "val"]) for (const k of ["images", "labels"]) fs.mkdirSync(path.join(OUT, m, k, s), { recursive: true });
  const names = NAMES[m].map((n, i) => `  ${i}: ${n}`).join("\n");
  fs.writeFileSync(path.join(OUT, m, "dataset.yaml"), `path: ${path.join(OUT, m)}\ntrain: images/train\nval: images/val\nnc: ${NAMES[m].length}\nnames:\n${names}\n`);
}

const vite = spawn(path.join(ROOT, "node_modules/.bin/vite"), ["--port", String(PORT), "--strictPort"], { cwd: path.join(ROOT, "apps/drone-sim"), stdio: "ignore", detached: true });
const stop = () => { try { process.kill(-vite.pid, "SIGTERM"); } catch {} };
process.on("exit", stop);
for (let t = 0; ; t++) {
  try { if ((await fetch(`http://localhost:${PORT}/sim/dataset.html`)).ok) break; } catch {}
  if (t > 120) throw new Error("vite did not start");
  await new Promise((r) => setTimeout(r, 500));
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("[pageerror]", e.message));
await page.goto(`http://localhost:${PORT}/sim/dataset.html`);
await page.waitForFunction(() => window.__datasetReady === true, null, { timeout: 60_000 });

const write = (m, split, name, dataUrl, boxes) => {
  fs.writeFileSync(path.join(OUT, m, "images", split, `${name}.jpg`), Buffer.from(dataUrl.split(",")[1], "base64"));
  fs.writeFileSync(path.join(OUT, m, "labels", split, `${name}.txt`), boxes.map((b) => `${b[0]} ${b.slice(1).map((x) => x.toFixed(6)).join(" ")}`).join("\n") + (boxes.length ? "\n" : ""));
};
const counts = { rgb: [0, 0, 0, 0], thermal: [0, 0] };
const total = N.rgbTrain + N.rgbVal;
const t0 = Date.now();
const meta = [];
for (let i = 0; i < total; i++) {
  const r = await page.evaluate(([s, k]) => window.__renderSample(s, k), [SEED, i]);
  const val = i >= N.rgbTrain;
  const split = val ? "val" : "train";
  const name = `s${String(i).padStart(5, "0")}`;
  write("rgb", split, `rgb_${name}`, r.rgb, r.labels.rgb);
  r.labels.rgb.forEach((b) => counts.rgb[b[0]]++);
  const thermal = val ? i - N.rgbTrain < N.thVal : i < N.thTrain;
  if (thermal) {
    write("thermal", split, `thermal_${name}`, r.thermal, r.labels.thermal);
    r.labels.thermal.forEach((b) => counts.thermal[b[0]]++);
  }
  meta.push({ i, split, thermal, defects: r.defects, rgb_boxes: r.labels.rgb.length, thermal_boxes: r.labels.thermal.length });
  if (i % 100 === 99) console.log(`${i + 1}/${total} samples, ${((Date.now() - t0) / (i + 1)).toFixed(0)} ms/sample`);
}
fs.writeFileSync(path.join(OUT, "generation_config.json"), JSON.stringify({
  generator: "render_scene.mjs (apps/drone-sim/dataset.html, three.js 0.170)", seed: SEED, counts: N,
  image_size: 640, classes: NAMES, instances: { rgb: Object.fromEntries(NAMES.rgb.map((n, k) => [n, counts.rgb[k]])), thermal: Object.fromEntries(NAMES.thermal.map((n, k) => [n, counts.thermal[k]])) },
  note: "SYNTHETIC: rendered with the simulator's procedural textures; thermal is simulated (fixed 25-75 C inferno scale).",
}, null, 2));
fs.writeFileSync(path.join(OUT, "samples.jsonl"), meta.map((m) => JSON.stringify(m)).join("\n") + "\n");
console.log("instances", JSON.stringify(counts), `in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
await browser.close();
stop();
process.exit(0);
