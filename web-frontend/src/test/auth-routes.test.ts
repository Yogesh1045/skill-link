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

vi.mock("../../../backend/src/store.js", () => ({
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
vi.mock("../../../backend/src/realtime.js", () => ({
  toUser: vi.fn(),
  toEveryone: vi.fn(),
  attachRealtime: vi.fn(),
  onlineCount: () => 0,
}));

const { default: authRoutes } = await import("../../../backend/src/routes/auth.js");
const { attachUser, hashPassword } = await import("../../../backend/src/auth.js");
const { resetRateLimits } = await import("../../../backend/src/security.js");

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
  // The sign-in limiter keeps its counters for the life of the process, so a
  // suite with more than twenty signups would start seeing 429 rather than the
  // behaviour it is actually asserting.
  resetRateLimits();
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

/* ------------------------------------------------------------------ */
/* Email as an identity of its own                                     */
/* ------------------------------------------------------------------ */

describe("signing up with an email address", () => {
  it("issues a code to an address nobody has registered, instead of 404ing", async () => {
    const res = await request(app())
      .post("/auth/request-otp")
      .send({ email: "newcomer@example.com" });

    expect(res.status).toBe(200);
    expect(res.body.registered).toBe(false);
    expect(res.body.challenge).toBeTruthy();
    // No provider is configured in tests, so the code comes back to the caller.
    expect(res.body.devCode).toMatch(/^\d{6}$/);
  });

  it("does not invent a phone number for an email-only challenge", async () => {
    const res = await request(app()).post("/auth/request-otp").send({ email: "newcomer@example.com" });

    // The screen prints whatever this is; "+91 null" was a real bug here.
    expect(res.body.phone).toBeUndefined();
    expect(res.body.phoneMasked).toBeNull();
    expect(res.body.emailMasked).toContain("@example.com");
  });

  it("rejects something that is not an address at all", async () => {
    const res = await request(app()).post("/auth/request-otp").send({ email: "not-an-email" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Enter a valid email address.");
  });

  it("turns a verified new address into an account, with no password and no phone", async () => {
    const agent = request(app());

    const issued = await agent.post("/auth/request-otp").send({ email: "newcomer@example.com" });
    const verified = await agent
      .post("/auth/verify-otp")
      .send({ challenge: issued.body.challenge, code: issued.body.devCode });

    expect(verified.status).toBe(200);
    expect(verified.body.registered).toBe(false);
    expect(verified.body.email).toBe("newcomer@example.com");

    const created = await agent.post("/auth/register").send({
      signupTicket: verified.body.signupTicket,
      email: "newcomer@example.com",
    });

    expect(created.status).toBe(201);
    expect(created.body.token).toBeTruthy();
    expect(created.body.user).toMatchObject({
      email: "newcomer@example.com",
      phone: null,
      emailVerified: true,
      // Derived from the address, because the website never asks for one.
      username: "newcomer",
      // A brand new account still has to pick a role before it is let in.
      role: null,
    });
  });

  it("signs the same address straight in the second time", async () => {
    const agent = request(app());

    const first = await agent.post("/auth/request-otp").send({ email: "newcomer@example.com" });
    const verifiedFirst = await agent
      .post("/auth/verify-otp")
      .send({ challenge: first.body.challenge, code: first.body.devCode });
    await agent.post("/auth/register").send({
      signupTicket: verifiedFirst.body.signupTicket,
      email: "newcomer@example.com",
    });

    const second = await agent.post("/auth/request-otp").send({ email: "newcomer@example.com" });
    expect(second.body.registered).toBe(true);

    const signedIn = await agent
      .post("/auth/verify-otp")
      .send({ challenge: second.body.challenge, code: second.body.devCode });

    expect(signedIn.status).toBe(200);
    expect(signedIn.body.registered).toBe(true);
    expect(signedIn.body.user.email).toBe("newcomer@example.com");
  });

  it("will not register against a ticket that was never issued", async () => {
    const res = await request(app()).post("/auth/register").send({
      signupTicket: "made-up",
      email: "newcomer@example.com",
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Verify your details again.");
  });

  it("refuses a second account on an address that is already taken", async () => {
    db.users.push(makeUser({ email: "taken@example.com", phone: null }));

    const agent = request(app());
    const issued = await agent.post("/auth/request-otp").send({ email: "someone.else@example.com" });
    const verified = await agent
      .post("/auth/verify-otp")
      .send({ challenge: issued.body.challenge, code: issued.body.devCode });

    // The ticket is for one address; claiming a different one must not work.
    const res = await agent.post("/auth/register").send({
      signupTicket: verified.body.signupTicket,
      email: "taken@example.com",
    });

    expect(res.status).toBe(400);
  });
});

/* ------------------------------------------------------------------ */
/* Google                                                              */
/* ------------------------------------------------------------------ */

describe("Sign in with Google", () => {
  it("reports Google as unavailable when no client id is configured", async () => {
    const res = await request(app()).get("/auth/providers");

    expect(res.status).toBe(200);
    expect(res.body.google).toEqual({ enabled: false, clientId: null });
  });

  it("refuses a credential outright rather than half-trusting it", async () => {
    const res = await request(app()).post("/auth/google").send({ credential: "anything" });

    expect(res.status).toBe(501);
    expect(res.body.error).toBe("Google sign-in is not set up on this server.");
  });

  it("rejects a malformed token once Google is switched on", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    try {
      const res = await request(app()).post("/auth/google").send({ credential: "not.a.jwt.at.all" });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe("That Google token is malformed.");
    } finally {
      delete process.env.GOOGLE_CLIENT_ID;
    }
  });

  it("never accepts an unsigned token that merely claims the right address", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    try {
      // A forged token: correct shape, correct audience, no valid signature.
      const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const forged = [
        b64({ alg: "RS256", kid: "whatever" }),
        b64({
          aud: "test-client.apps.googleusercontent.com",
          iss: "https://accounts.google.com",
          email: "attacker@example.com",
          email_verified: true,
          exp: Math.floor(Date.now() / 1000) + 3600,
          iat: Math.floor(Date.now() / 1000),
        }),
        Buffer.from("garbage").toString("base64url"),
      ].join(".");

      const res = await request(app()).post("/auth/google").send({ credential: forged });

      expect(res.status).toBe(401);
      expect(db.users).toHaveLength(0);
    } finally {
      delete process.env.GOOGLE_CLIENT_ID;
    }
  });
});

/* ------------------------------------------------------------------ */
/* Signing up with a password, nothing verified first                  */
/* ------------------------------------------------------------------ */

describe("POST /auth/signup", () => {
  const good = {
    username: "yogesh_r",
    email: "yogesh@example.com",
    password: "hunter2",
    confirmPassword: "hunter2",
  };

  it("creates the account and signs straight into it", async () => {
    const res = await request(app()).post("/auth/signup").send(good);

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({
      username: "yogesh_r",
      email: "yogesh@example.com",
      phone: null,
      // Nothing proved the address, so it must not claim otherwise.
      emailVerified: false,
      // A brand new account still has to pick a role before it is let in.
      role: null,
    });
  });

  it("never sends the password back, hashed or otherwise", async () => {
    const res = await request(app()).post("/auth/signup").send(good);

    expect(res.body.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
  });

  it("signs in afterwards with the password that was chosen", async () => {
    const agent = request(app());
    await agent.post("/auth/signup").send(good);

    const res = await agent
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "hunter2" });

    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe("yogesh_r");
  });

  it("accepts the email address as the identifier too", async () => {
    const agent = request(app());
    await agent.post("/auth/signup").send(good);

    const res = await agent
      .post("/auth/login")
      .send({ identifier: "yogesh@example.com", password: "hunter2" });

    expect(res.status).toBe(200);
  });

  it("rejects the wrong password", async () => {
    const agent = request(app());
    await agent.post("/auth/signup").send(good);

    const res = await agent
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "not-it" });

    expect(res.status).toBe(401);
  });

  it("catches two passwords that don't match, even though the form should have", async () => {
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...good, confirmPassword: "something-else" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Those two passwords don't match.");
    expect(db.users).toHaveLength(0);
  });

  it("refuses a username somebody already holds, whatever the casing", async () => {
    const agent = request(app());
    await agent.post("/auth/signup").send(good);

    const res = await agent
      .post("/auth/signup")
      .send({ ...good, username: "YOGESH_R", email: "other@example.com" });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("That username is taken.");
  });

  it("refuses an email address somebody already registered", async () => {
    const agent = request(app());
    await agent.post("/auth/signup").send(good);

    const res = await agent
      .post("/auth/signup")
      .send({ ...good, username: "someone_else" });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("That email is already registered.");
  });

  it.each([
    ["a username under 3 characters", { username: "yo" }, "Username needs at least 3 characters."],
    ["a username with spaces in it", { username: "yogesh r" }, "Usernames can use letters, numbers, dots, dashes and underscores."],
    ["something that is not an address", { email: "not-an-email" }, "Enter a valid email address."],
    ["a password under 6 characters", { password: "abc", confirmPassword: "abc" }, "Password must be at least 6 characters."],
  ])("rejects %s", async (_label, override, message) => {
    const res = await request(app()).post("/auth/signup").send({ ...good, ...override });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(message);
    expect(db.users).toHaveLength(0);
  });

  it("hands the platform to the first account on an empty database", async () => {
    const res = await request(app()).post("/auth/signup").send(good);

    expect(res.body.user.isAdmin).toBe(true);
  });

  it("does not hand it to the second", async () => {
    const agent = request(app());
    await agent.post("/auth/signup").send(good);

    const res = await agent
      .post("/auth/signup")
      .send({ ...good, username: "second", email: "second@example.com" });

    expect(res.body.user.isAdmin).toBe(false);
  });
});
