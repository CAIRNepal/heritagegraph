// Cross-platform Python launcher: tries python3, python, then py (Windows launcher).
// Usage: node scripts/run-python.mjs <script.py> [args...]
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("usage: run-python.mjs <script.py> [args...]");
  process.exit(2);
}

for (const cmd of ["python3", "python", "py"]) {
  // Probe first: the Windows Store "python3" alias exists but fails to run.
  const probe = spawnSync(cmd, ["-c", "import sys"], { stdio: "ignore" });
  if (probe.error || probe.status !== 0) continue;
  const run = spawnSync(cmd, args, {
    stdio: "inherit",
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
  });
  process.exit(run.status ?? 1);
}

console.error("No working Python interpreter found (tried python3, python, py).");
process.exit(1);
