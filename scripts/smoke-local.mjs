// Build output must exist (npm run build). Starts `vite preview` (the real
// Worker in workerd), runs scripts/smoke.mjs against it, then stops the whole
// preview process tree, on Windows too, where killing the npx wrapper alone
// leaves workerd running and holding the port.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 4173;
const BASE = `http://localhost:${PORT}`;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isWin = process.platform === "win32";

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
  cwd: root,
  shell: isWin,
  detached: !isWin, // own process group, so we can kill the group on Unix
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

function stopServer() {
  if (server.exitCode !== null) return;
  if (isWin) spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(-server.pid, "SIGTERM");
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error(`preview exited early:\n${log}`);
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`preview did not start within 60 s:\n${log}`);
}

let code = 1;
try {
  await waitForServer();
  const run = spawnSync(process.execPath, [path.join(root, "scripts", "smoke.mjs"), BASE], {
    stdio: "inherit",
  });
  code = run.status ?? 1;
} catch (err) {
  console.error(err.message);
} finally {
  stopServer();
}
process.exit(code);
