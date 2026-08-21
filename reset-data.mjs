/**
 * Wipes every account, task, message and upload, so the next person to sign up
 * becomes the platform admin again. Use it to start a demo from nothing.
 *
 *   node reset-data.mjs
 *
 * Stop the server first — it holds the database in memory and would write it
 * back on shutdown.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";

const dataDir = path.join(import.meta.dirname, "server", "data");
const dbFile = path.join(dataDir, "db.json");
const uploadDir = path.join(dataDir, "uploads");

const users = fs.existsSync(dbFile)
  ? (JSON.parse(fs.readFileSync(dbFile, "utf8")).users ?? []).length
  : 0;

if (!users && !fs.existsSync(uploadDir)) {
  console.log("Nothing to reset — the database is already empty.");
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const answer = await rl.question(
  `This deletes ${users} account(s) and every task, message and uploaded file. Type "reset" to confirm: `,
);
rl.close();

if (answer.trim().toLowerCase() !== "reset") {
  console.log("Cancelled — nothing was deleted.");
  process.exit(0);
}

fs.rmSync(dbFile, { force: true });
fs.rmSync(uploadDir, { recursive: true, force: true });
fs.mkdirSync(uploadDir, { recursive: true });

console.log("Done. Start the server and the first account you create becomes the admin.");
