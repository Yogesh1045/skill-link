/**
 * SKILL LINK — shared test harness.
 *
 * Every suite in tests/ runs against an in-memory database built fresh for each
 * test. Nothing here ever touches server/data/db.json: that file is a live
 * database holding real personal data, and a test run must never read, write or
 * migrate it.
 *
 * The store mock itself cannot live in this file — `vi.mock` is hoisted above
 * imports, so each spec declares its own factory with `vi.hoisted`. What lives
 * here is everything that does NOT need hoisting: the database shape, record
 * factories, and the Express app builder.
 */
import express, { type Express } from "express";

/* ------------------------------------------------------------------ */
/* The database                                                        */
/* ------------------------------------------------------------------ */

export interface TestDb {
  users: any[];
  otps: any[];
  tasks: any[];
  applications: any[];
  conversations: any[];
  messages: any[];
  reports: any[];
  transactions: any[];
  payments: any[];
  teams: any[];
  reviews: any[];
  notifications: any[];
  meta: Record<string, unknown>;
  [key: string]: any;
}

/** A brand-new database. Mirrors EMPTY() in server/src/store.js. */
export function emptyDb(): TestDb {
  return {
    users: [],
    otps: [],
    tasks: [],
    applications: [],
    conversations: [],
    messages: [],
    reports: [],
    transactions: [],
    payments: [],
    teams: [],
    reviews: [],
    notifications: [],
    meta: { createdAt: new Date().toISOString(), version: 1 },
  };
}

/** Empties a db in place, so `beforeEach` can reset the one the mock closed over. */
export function resetDb(db: TestDb): void {
  for (const key of Object.keys(db)) {
    if (Array.isArray(db[key])) db[key].length = 0;
  }
  db.meta = { createdAt: new Date().toISOString(), version: 1 };
}

/**
 * The store API, built over a plain object. Returned as the `vi.mock` factory's
 * module shape — specs spread this into their factory.
 */
export function storeApi(db: TestDb) {
  return {
    db,
    DATA_DIR: "/tmp/skilllink-test",
    UPLOAD_DIR: "/tmp/skilllink-test/uploads",
    save: () => {},
    saveNow: () => {},
    find: (c: string, p: (r: any) => boolean) => db[c].find(p),
    filter: (c: string, p: (r: any) => boolean) => db[c].filter(p),
    byId: (c: string, recordId: string) => db[c].find((r: any) => r.id === recordId),
    insert: (c: string, record: any) => {
      db[c].push(record);
      return record;
    },
    update: (c: string, recordId: string, patch: Record<string, unknown>) => {
      const row = db[c].find((r: any) => r.id === recordId);
      if (row) Object.assign(row, patch);
      return row;
    },
    remove: (c: string, recordId: string) => {
      const at = db[c].findIndex((r: any) => r.id === recordId);
      if (at >= 0) db[c].splice(at, 1);
    },
  };
}

/** Realtime needs a live socket server to exist; no route's behaviour depends on it. */
export function realtimeStub() {
  return {
    toUser: () => {},
    toUsers: () => {},
    toEveryone: () => {},
    toConversation: () => {},
    attachRealtime: () => {},
    onlineCount: () => 0,
  };
}

/* ------------------------------------------------------------------ */
/* Record factories                                                    */
/* ------------------------------------------------------------------ */

let seq = 0;
/** Unique within a run, stable in shape — ids read like the real ones. */
export const nextId = (prefix: string) => `${prefix}_t${(seq += 1).toString().padStart(5, "0")}`;

export const IN_RADIUS = { lat: 12.9716, lng: 77.5946, label: "Bengaluru" };
/** ~1.2 km north — comfortably inside the 3 km rule. */
export const NEARBY = { lat: 12.9824, lng: 77.5946, label: "Nearby" };
/** ~450 km away — comfortably outside it. */
export const FAR_AWAY = { lat: 17.385, lng: 78.4867, label: "Hyderabad" };

export function makeUser(over: Record<string, any> = {}): any {
  const n = seq + 1;
  return {
    id: nextId("usr"),
    phone: null,
    username: `user${n}`,
    name: `Test User ${n}`,
    email: `user${n}@example.com`,
    emailVerified: false,
    passwordHash: null,
    googleId: null,
    role: "both",
    isAdmin: false,
    headline: null,
    bio: null,
    skills: [],
    interests: [],
    links: {},
    hourlyRate: null,
    availability: "available",
    avatarUrl: null,
    location: { ...IN_RADIUS },
    shareLocation: true,
    verification: { status: "approved", licences: [] },
    rating: 5,
    reviewCount: 0,
    completedTasks: 0,
    strikes: 0,
    strikeLog: [],
    latePenalties: 0,
    finesOwed: 0,
    walletBalance: 0,
    banned: false,
    banReason: null,
    sessions: [],
    createdAt: new Date().toISOString(),
    ...over,
  };
}

export function makeTask(over: Record<string, any> = {}): any {
  const n = seq + 1;
  return {
    id: nextId("tsk"),
    posterId: "usr_missing",
    acceptorId: null,
    conversationId: null,
    title: `Fix the kitchen tap ${n}`,
    description: "The tap in the kitchen drips all night and needs a new washer.",
    tag: "Manual",
    skills: [],
    budget: 500,
    currency: "INR",
    location: { ...IN_RADIUS },
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    workMode: "in_person",
    urgency: "flexible",
    status: "open",
    milestones: [],
    lateEvents: [],
    applicationCount: 0,
    views: 0,
    viewedBy: [],
    escrow: { funded: 0, released: 0 },
    createdAt: new Date().toISOString(),
    deletedAt: null,
    ...over,
  };
}

/**
 * Gives a user a live session and returns the bearer token.
 *
 * Deliberately not routed through createSession(): a session is just a row on
 * the user, and building it here keeps the auth suite free to test the real
 * createSession separately without every other suite depending on it.
 */
export function sessionFor(user: any, device = "vitest"): string {
  const bearer = `tok_${nextId("s")}_${Math.random().toString(36).slice(2, 12)}`;
  user.sessions = user.sessions ?? [];
  user.sessions.push({
    token: bearer,
    device,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
  });
  return bearer;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/* ------------------------------------------------------------------ */
/* The app under test                                                  */
/* ------------------------------------------------------------------ */

/**
 * Mounts routers exactly as server/src/index.js does, minus the pieces that
 * need a disk or a socket: same JSON parser, same attachUser, same 404 and
 * error handlers. Tests therefore exercise the real middleware chain.
 */
export function mount(
  attachUser: express.RequestHandler,
  routers: Record<string, express.Router>,
): Express {
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(attachUser);
  for (const [path, router] of Object.entries(routers)) app.use(path, router);
  app.use((_req, res) => res.status(404).json({ error: "Not found." }));
  app.use((err: any, _req: any, res: any, _next: any) => {
    res.status(err?.status ?? 500).json({ error: err?.message ?? "Something went wrong." });
  });
  return app;
}
