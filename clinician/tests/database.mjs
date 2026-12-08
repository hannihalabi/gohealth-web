import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// GOHEALTH_BACKEND_DIR may override the sibling checkout location.
const backend = process.env.GOHEALTH_BACKEND_DIR
  ? resolve(process.env.GOHEALTH_BACKEND_DIR)
  : fileURLToPath(new URL("../../../gohealth-backend/", import.meta.url));
const entry = resolve(backend, "tests/database.mjs");
if (!existsSync(entry)) {
  console.error("Missing GoHealth backend checkout. See the root README or set GOHEALTH_BACKEND_DIR.");
  process.exit(1);
}
const result = spawnSync(process.execPath, [entry], { cwd: backend, stdio: "inherit" });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
