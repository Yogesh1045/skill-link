/**
 * Loads server/.env before anything else reads process.env.
 *
 * Node has done this natively since v21, so there is no dependency here. This
 * module is imported first in index.js precisely so that a provider key placed
 * in .env is visible to every module that loads afterwards.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");

if (fs.existsSync(envFile)) {
  if (typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envFile);
    console.log("[env] loaded server/.env");
  } else {
    // Node 20 and older: a small parser is cheaper than a dependency.
    for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (!match || line.trimStart().startsWith("#")) continue;
      const value = (match[2] ?? "").trim().replace(/^["']|["']$/g, "");
      if (!(match[1] in process.env)) process.env[match[1]] = value;
    }
    console.log("[env] loaded server/.env");
  }
}
