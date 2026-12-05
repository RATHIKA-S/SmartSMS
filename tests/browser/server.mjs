// Starts an isolated local Worker with the production dashboard as static assets.
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
const assets = resolve("apps/dashboard/out");
if (!existsSync(join(assets, "login", "index.html")))
  throw Error("Build the dashboard with npm run build first.");
const state = mkdtempSync(join(tmpdir(), "smartsms-ui-")),
  cwd = resolve("services/api");
const cli = resolve("node_modules/wrangler/bin/wrangler.js");
const migration = spawnSync(
  process.execPath,
  [
    cli,
    "d1",
    "migrations",
    "apply",
    "smartsms",
    "--local",
    "--persist-to",
    state,
  ],
  { cwd, stdio: "inherit" },
);
if (migration.status !== 0) {
  rmSync(state, { recursive: true, force: true });
  process.exit(1);
}
const worker = spawn(
  process.execPath,
  [
    cli,
    "dev",
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    "4173",
    "--inspector-port",
    "9241",
    "--persist-to",
    state,
    "--assets",
    assets,
  ],
  { cwd, stdio: "inherit" },
);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => worker.kill());
worker.on("exit", (code) => {
  rmSync(state, { recursive: true, force: true, maxRetries: 4 });
  process.exit(code ?? 0);
});
