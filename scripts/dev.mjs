// `npm run dev`: one origin for the whole MVP at http://localhost:5180.
// - drone simulator: Vite on :5181 with base /sim/ (reached through the dashboard proxy);
// - dashboard: Vite on :5180, proxies /sim/ and serves the backend SharedWorker /si-mock-worker.js.
// No Docker, no Python: the backend runs in the browser (packages/mock-server).
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VITE = path.join(ROOT, "node_modules", ".bin", "vite");
const PORT = process.env.PORT ?? "5180";
const SIM_PORT = process.env.SIM_PORT ?? "5181";
const env = { ...process.env, PORT, SIM_PORT };

const children = [
  ["drone-sim", "apps/drone-sim"],
  ["dashboard", "apps/dashboard"],
].map(([name, dir]) => {
  const child = spawn(VITE, [], { cwd: path.join(ROOT, dir), env, stdio: ["ignore", "pipe", "pipe"] });
  const tag = `[${name}] `;
  const relay = (stream, out) => stream.on("data", (b) => out.write(b.toString().replace(/^(?=.)/gm, tag)));
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  child.on("exit", (code) => {
    console.log(`${tag}exited (${code ?? "signal"})`);
    shutdown(code ?? 1);
  });
  return child;
});

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log(`SMART SOLAR: dashboard http://localhost:${PORT}/  ·  drone simulator http://localhost:${PORT}/sim/`);
