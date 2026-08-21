// @vitest-environment node
/**
 * SKILL LINK — auth route tests.
 *
 * The store is mocked, so nothing here touches server/data/db.json. That file
 * is a live database holding real personal data; a test run must never read,
 * write or migrate it. Everything below runs against an in-memory db built
 * fresh for each test.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

/** The in-memory stand-in for the on-disk database. Rebuilt per test. */
const db: any = { users: [], otps: [] };

vi.mock("../../server/src/store.js", () => ({
  db,
  DATA_DIR: "/tmp/skilllink-test",
  UPLOAD_DIR: "/tmp/skilllink-test/uploads",
  save: vi.fn(),
  saveNow: vi.fn(),
  find: (c: string, p: any) => db[c].find(p),
  filter: (c: string, p: any) => db[c].filter(p),
  byId: (c: string, id: string) => db[c].find((r: any) => r.id === id),
  insert: (c: string, record: any) => {
    db[c].push(record);
    return record;
  },
  update: vi.fn(),
  remove: vi.fn(),
}));

// Sockets are irrelevant to these routes and need a live server to exist.
vi.mock("../../server/src/realtime.js", () => ({
  toUser: vi.fn(),
  toEveryone: vi.fn(),
  attachRealtime: vi.fn(),
  onlineCount: () => 0,
}));

const { default: authRoutes } = await import("../../server/src/routes/auth.js");
const { attachUser, hashPassword } = await import("../../server/src/auth.js");

function makeUser(over: Record<string, any> = {}) {
  return {
    id: over.id ?? "usr_1",
    phone: "9876543210",
    username: "ewfwef",
    name: "Test Poster",
    email: "poster@example.com",
    passwordHash: hashPassword("hunter2"),
    role: "poster",
    isAdmin: false,
    avatarUrl: null,
    banned: false,
    sessions: [],
    ...over,
  };
}

function app() {
  const a = express();
  a.use(express.json());
  a.use(attachUser);
  a.use("/auth", authRoutes);
  return a;
}

beforeEach(() => {
  db.users = [];
  db.otps = [];
});

describe("GET /auth/accounts", () => {
  it("lists every account without asking for a credential", async () => {
    db.users.push(makeUser(), makeUser({ id: "usr_2", username: "yogeshkannah", isAdmin: true }));

    const res = await request(app()).get("/auth/accounts");

    expect(res.status).toBe(200);
    expect(res.body.accounts).toHaveLength(2);
    expect(res.body.accounts[0]).toMatchObject({ id: "usr_1", username: "ewfwef", isAdmin: false });
    expect(res.body.accounts[1]).toMatchObject({ id: "usr_2", isAdmin: true });
  });

  it("never leaks a password hash, phone number or session token", async () => {
    db.users.push(makeUser({ sessions: [{ token: "secret-token" }] }));

    const res = await request(app()).get("/auth/accounts");

    const account = res.body.accounts[0];
    expect(account).not.toHaveProperty("passwordHash");
    expect(account).not.toHaveProperty("phone");
    expect(account).not.toHaveProperty("email");
    expect(account).not.toHaveProperty("sessions");
    expect(JSON.stringify(res.body)).not.toContain("secret-token");
  });

  it("returns an empty list rather than an error when nobody exists", async () => {
    const res = await request(app()).get("/auth/accounts");
    expect(res.status).toBe(200);
    expect(res.body.accounts).toEqual([]);
  });
});

describe("POST /auth/session", () => {
  it("mints a working session for any account id, with no proof", async () => {
    db.users.push(makeUser());

    const res = await request(app()).post("/auth/session").send({ userId: "usr_1" });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.id).toBe("usr_1");
    expect(db.users[0].sessions).toHaveLength(1);
  });

  it("rejects an unknown account id with 404", async () => {
    const res = await request(app()).post("/auth/session").send({ userId: "usr_nope" });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("No such account.");
  });

  it("rejects a missing userId with 404 rather than crashing", async () => {
    const res = await request(app()).post("/auth/session").send({});
    expect(res.status).toBe(404);
  });

  it("strips the password hash from the returned user", async () => {
    db.users.push(makeUser());
    const res = await request(app()).post("/auth/session").send({ userId: "usr_1" });
    expect(res.body.user).not.toHaveProperty("passwordHash");
  });

  it("issues a token that authenticates GET /auth/me as that account", async () => {
    db.users.push(makeUser());
    const { body } = await request(app()).post("/auth/session").send({ userId: "usr_1" });

    const me = await request(app()).get("/auth/me").set("Authorization", `Bearer ${body.token}`);

    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe("ewfwef");
  });

  it("switches identity: a second session is a different account", async () => {
    db.users.push(makeUser(), makeUser({ id: "usr_2", username: "yogeshkannah", isAdmin: true }));
    const a = await request(app()).post("/auth/session").send({ userId: "usr_1" });
    const b = await request(app()).post("/auth/session").send({ userId: "usr_2" });

    expect(a.body.token).not.toBe(b.body.token);
    expect(a.body.user.isAdmin).toBe(false);
    expect(b.body.user.isAdmin).toBe(true);
  });
});

describe("GET /auth/me", () => {
  it("refuses an anonymous caller", async () => {
    const res = await request(app()).get("/auth/me");
    expect(res.status).toBe(401);
  });

  it("refuses a made-up bearer token", async () => {
    db.users.push(makeUser());
    const res = await request(app()).get("/auth/me").set("Authorization", "Bearer not-a-real-token");
    expect(res.status).toBe(401);
  });

  it("refuses a banned account even with a valid token", async () => {
    db.users.push(makeUser({ banned: true, banReason: "spam" }));
    const { body } = await request(app()).post("/auth/session").send({ userId: "usr_1" });

    const res = await request(app()).get("/auth/me").set("Authorization", `Bearer ${body.token}`);

    expect(res.status).toBe(403);
    expect(res.body.banned).toBe(true);
  });
});

describe("POST /auth/logout", () => {
  it("destroys the session so the token stops working", async () => {
    db.users.push(makeUser());
    const { body } = await request(app()).post("/auth/session").send({ userId: "usr_1" });

    const out = await request(app()).post("/auth/logout").set("Authorization", `Bearer ${body.token}`);
    expect(out.status).toBe(200);

    const after = await request(app()).get("/auth/me").set("Authorization", `Bearer ${body.token}`);
    expect(after.status).toBe(401);
  });
});

describe("POST /auth/login", () => {
  it("accepts the right password and returns a token", async () => {
    db.users.push(makeUser());
    const res = await request(app()).post("/auth/login").send({ identifier: "poster@example.com", password: "hunter2" });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  it("rejects the wrong password with 401", async () => {
    db.users.push(makeUser());
    const res = await request(app()).post("/auth/login").send({ identifier: "poster@example.com", password: "wrong" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Wrong credentials.");
  });

  it("rejects an unknown identifier with 401, not 404", async () => {
    const res = await request(app()).post("/auth/login").send({ identifier: "ghost@example.com", password: "hunter2" });
    expect(res.status).toBe(401);
  });
});
