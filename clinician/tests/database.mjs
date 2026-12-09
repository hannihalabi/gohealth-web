// The database lives in hannihalabi/gohealth-backend. This runs that repository's regression suite
// from a checkout next to gohealth-web (or GOHEALTH_BACKEND_DIR), so `npm run test:database` keeps working.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const backend = process.env.GOHEALTH_BACKEND_DIR
  ? resolve(process.env.GOHEALTH_BACKEND_DIR)
  : fileURLToPath(new URL("../../../gohealth-backend/", import.meta.url));
if (!existsSync(resolve(backend, "tests/database.mjs"))) {
  console.error(`No gohealth-backend checkout at ${backend}. Clone hannihalabi/gohealth-backend next to gohealth-web, run npm ci there, or set GOHEALTH_BACKEND_DIR.`);
  process.exit(1);
}
for (const script of ["tests/database.mjs", "scripts/check-client-calls.mjs"]) {
  const args = script.startsWith("scripts") ? [resolve(backend, script), "web", fileURLToPath(new URL("../../", import.meta.url))] : [resolve(backend, script)];
  const result = spawnSync(process.execPath, args, { cwd: backend, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
