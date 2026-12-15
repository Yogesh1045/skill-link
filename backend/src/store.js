/**
 * SKILL LINK — local disk store.
 *
 * Every record the app creates lives in one JSON file on this laptop
 * (server/data/db.json) and every uploaded proof photo/video/licence lives in
 * server/data/uploads/. Nothing leaves the machine, and nothing needs a cloud
 * database — pulling the plug and starting the server again restores the exact
 * same marketplace.
 *
 * Writes are debounced and atomic: we serialise to a temp file and rename over
 * the real one, so a crash mid-write can never leave a half-written database.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = path.join(HERE, "..", "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "db.json");
const TMP_FILE = path.join(DATA_DIR, "db.json.tmp");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/** Shape of a brand-new database. Adding a key here migrates old files for free. */
const EMPTY = () => ({
  users: [],
  otps: [],
  tasks: [],
  applications: [],
  conversations: [],
  messages: [],
  reports: [],
  transactions: [],
  /**
   * Gateway orders, kept separately from the wallet ledger. The ledger records
   * what the marketplace did with money; this records what a payment gateway
   * said about it, including orders that were created and never paid. Keeping
   * them apart is what makes "this order already credited" answerable.
   */
  payments: [],
  teams: [],
  reviews: [],
  notifications: [],
  meta: { createdAt: new Date().toISOString(), version: 1 },
});

function load() {
  if (!fs.existsSync(DB_FILE)) return EMPTY();
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    // Merge over EMPTY() so a database written by an older build gains any
    // collection added since, instead of throwing on `undefined.push`.
    return { ...EMPTY(), ...parsed };
  } catch (err) {
    // A corrupt file is worth keeping for forensics rather than silently losing.
    const backup = `${DB_FILE}.corrupt-${Date.now()}`;
    fs.renameSync(DB_FILE, backup);
    console.error(`[store] db.json was unreadable (${err.message}). Moved to ${backup}, starting fresh.`);
    return EMPTY();
  }
}

export const db = load();

let pending = null;
let writing = false;

function flush() {
  pending = null;
  if (writing) return;
  writing = true;
  try {
    fs.writeFileSync(TMP_FILE, JSON.stringify(db, null, 2));
    fs.renameSync(TMP_FILE, DB_FILE);
  } catch (err) {
    console.error("[store] failed to persist:", err.message);
  } finally {
    writing = false;
  }
}

/**
 * Queue a save. Called after every mutation; batching means a burst of chat
 * messages costs one disk write instead of twenty.
 */
export function save() {
  if (pending) return;
  pending = setTimeout(flush, 120);
}

/** Force everything to disk right now — used on shutdown. */
export function saveNow() {
  if (pending) clearTimeout(pending);
  flush();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    saveNow();
    console.log("\n[store] data saved. Bye.");
    process.exit(0);
  });
}
process.on("exit", saveNow);

/* ------------------------------------------------------------------ */
/* Tiny query helpers                                                  */
/* ------------------------------------------------------------------ */

export const find = (collection, predicate) => db[collection].find(predicate);
export const filter = (collection, predicate) => db[collection].filter(predicate);
export const byId = (collection, id) => db[collection].find((r) => r.id === id);

export function insert(collection, record) {
  db[collection].push(record);
  save();
  return record;
}

export function update(collection, id, patch) {
  const record = byId(collection, id);
  if (!record) return null;
  Object.assign(record, patch, { updatedAt: new Date().toISOString() });
  save();
  return record;
}

export function remove(collection, id) {
  const index = db[collection].findIndex((r) => r.id === id);
  if (index === -1) return false;
  db[collection].splice(index, 1);
  save();
  return true;
}
