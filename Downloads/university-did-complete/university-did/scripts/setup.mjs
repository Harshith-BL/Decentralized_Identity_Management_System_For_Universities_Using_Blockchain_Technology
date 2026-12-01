// One-command setup: installs dependencies in every package and creates backend/.env.
// Usage (from the project root):  npm run setup
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const major = Number(process.versions.node.split(".")[0]);
if (major < 18) {
  console.error(`Node.js 18 or newer is required (you have ${process.versions.node}). Install the LTS from https://nodejs.org`);
  process.exit(1);
}

for (const dir of ["contracts", "backend", "frontend"]) {
  console.log(`\n=== npm install in ${dir} ===`);
  const r = spawnSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: path.join(root, dir), stdio: "inherit", shell: true });
  if (r.status !== 0) {
    console.error(`\nnpm install failed in ${dir}.`);
    process.exit(r.status ?? 1);
  }
}

const envFile = path.join(root, "backend", ".env");
if (!fs.existsSync(envFile)) {
  const example = fs.readFileSync(path.join(root, "backend", ".env.example"), "utf8");
  const secret = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(envFile, example.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`));
  console.log("\nCreated backend/.env with a fresh random JWT_SECRET.");
} else {
  console.log("\nbackend/.env already exists, leaving it as it is.");
}

console.log(`
Setup finished.

Next:
  1. Make sure PostgreSQL is running and DATABASE_URL in backend/.env points to it
     (default: postgresql://did:did@localhost:5432/did_university). With Docker you can run only the database:
         docker compose up -d postgres
  2. Start everything:   npm run dev
  3. Optional demo data: npm run demo     (after the stack is up)
`);
