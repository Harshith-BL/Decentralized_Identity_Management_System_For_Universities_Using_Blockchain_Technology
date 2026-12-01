// Starts the whole system in one terminal:
//   local blockchain -> deploy contracts -> database setup -> backend -> admin, wallet and verifier portals
// Usage (from the project root):  npm run dev
// Options:  --only=chain | --only=backend | --only=frontend   (start just one group)
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isWin = process.platform === "win32";
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "").slice(7);

const C = { chain: 36, deploy: 35, db: 35, backend: 33, admin: 32, wallet: 34, verifier: 31 };
const color = (name, text) => `\x1b[${C[name] ?? 37}m[${name}]\x1b[0m ${text}`;

const children = [];
let stopping = false;

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  console.log("\nStopping all services...");
  for (const c of children) {
    try {
      if (isWin) spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-c.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

function pipeLines(name, stream) {
  let buf = "";
  stream.on("data", (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const l of lines) if (l.trim()) console.log(color(name, l));
  });
}

function start(name, cmd, cwd) {
  const child = spawn(cmd, { cwd: path.join(root, cwd), shell: true, detached: !isWin, env: { ...process.env, FORCE_COLOR: "0" } });
  children.push(child);
  pipeLines(name, child.stdout);
  pipeLines(name, child.stderr);
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(color(name, `exited unexpectedly (code ${code}). Stopping everything.`));
      stopAll(1);
    }
  });
}

function runOnce(name, cmd, cwd, hint) {
  console.log(color(name, `running: ${cmd}`));
  const r = spawnSync(cmd, { cwd: path.join(root, cwd), shell: true, encoding: "utf8" });
  for (const l of (r.stdout + r.stderr).split(/\r?\n/)) if (l.trim()) console.log(color(name, l));
  if (r.status !== 0) {
    console.error(`\n${name} step failed.${hint ? "\n" + hint : ""}`);
    stopAll(1);
    return false;
  }
  return true;
}

const portOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
    s.setTimeout(800, () => (s.destroy(), resolve(false)));
  });

async function waitForPort(name, port, seconds = 180) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (stopping) return false;
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 700));
  }
  console.error(color(name, `did not open port ${port} within ${seconds}s`));
  stopAll(1);
  return false;
}

async function service(name, cmd, cwd, port) {
  if (await portOpen(port)) {
    console.log(color(name, `port ${port} is already in use, assuming it is already running and reusing it`));
    return true;
  }
  start(name, cmd, cwd);
  return waitForPort(name, port);
}

async function main() {
  const doChain = !only || only === "chain" || only === "backend";
  const doBackend = !only || only === "backend";
  const doFrontend = !only || only === "frontend";

  if (doChain) {
    if (!(await service("chain", "npx hardhat node", "contracts", 8545))) return;
    if (!runOnce("deploy", "npm run deploy:local", "contracts")) return;
  }
  if (doBackend) {
    if (!runOnce("db", "npm run db:setup", "backend", "Is PostgreSQL running, and does DATABASE_URL in backend/.env match it?\n(Docker option: docker compose up -d postgres)")) return;
    if (!(await service("backend", "npm run dev", "backend", 4000))) return;
  }
  if (doFrontend) {
    const [a, w, v] = await Promise.all([
      service("admin", "npm run dev:admin", "frontend", 5173),
      service("wallet", "npm run dev:wallet", "frontend", 5174),
      service("verifier", "npm run dev:verifier", "frontend", 5175),
    ]);
    if (!(a && w && v)) return;
  }

  console.log(`
\x1b[1mAll services are running.\x1b[0m
  Admin portal     http://localhost:5173   (admin@university.edu / Admin@12345)
  Student wallet   http://localhost:5174
  Verifier portal  http://localhost:5175
  Backend API      http://localhost:4000/api/health
Press Ctrl+C to stop.`);
}

main().catch((e) => {
  console.error(e);
  stopAll(1);
});
