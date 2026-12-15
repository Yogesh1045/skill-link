// @vitest-environment node
/**
 * SKILL LINK — functional tests: the auth surface.
 *
 * Every door into the app: passwords, one-time codes, Google, the LAN account
 * switcher, and the session that each of them mints. The store is mocked, so
 * nothing here touches server/data/db.json.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import {
  emptyDb, resetDb, storeApi, realtimeStub, makeUser, sessionFor, bearer, mount, IN_RADIUS,
} from "../helpers/harness";

const h = vi.hoisted(() => {
  const db: any = {
    users: [], otps: [], tasks: [], applications: [], conversations: [], messages: [],
    reports: [], transactions: [], teams: [], reviews: [], notifications: [], meta: {},
  };
  return { db };
});

vi.mock("../../backend/src/store.js", () => storeApi(h.db));
vi.mock("../../backend/src/realtime.js", () => realtimeStub());

const { default: authRoutes } = await import("../../backend/src/routes/auth.js");
const { attachUser, hashPassword, createSession } = await import("../../backend/src/auth.js");
const { resetRateLimits } = await import("../../backend/src/security.js");

const app = () => mount(attachUser, { "/auth": authRoutes });

/** A user who can actually sign in with a password. */
function passwordUser(over: Record<string, any> = {}) {
  return makeUser({ passwordHash: hashPassword("hunter2"), ...over });
}

beforeEach(() => {
  resetDb(h.db);
  Object.assign(h.db, { meta: emptyDb().meta });
  // The sign-in limiter is process-wide state; without this, a suite that
  // signs in more than twenty times starts failing on 429 instead of logic.
  resetRateLimits();
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.SKILLLINK_ADMIN_PHONE;
});

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

describe("GET /auth/providers", () => {
  it("answers 200 so the sign-in screen can always render", async () => {
    const res = await request(app()).get("/auth/providers");
    expect(res.status).toBe(200);
  });

  it("reports Google as disabled when no client id is configured", async () => {
    const res = await request(app()).get("/auth/providers");
    expect(res.body.google).toEqual({ enabled: false, clientId: null });
  });

  it("reports Google as enabled once a client id is set", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    const res = await request(app()).get("/auth/providers");
    expect(res.body.google.enabled).toBe(true);
    expect(res.body.google.clientId).toBe("test-client.apps.googleusercontent.com");
  });

  it("needs no session of its own", async () => {
    const res = await request(app()).get("/auth/providers");
    expect(res.status).not.toBe(401);
  });

  it("never leaks a client secret", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    const res = await request(app()).get("/auth/providers");
    expect(JSON.stringify(res.body)).not.toMatch(/secret/i);
  });
});

/* ------------------------------------------------------------------ */
/* Signing up with a password                                          */
/* ------------------------------------------------------------------ */

const validSignup = {
  username: "yogesh_r",
  email: "yogesh@example.com",
  password: "hunter2",
  confirmPassword: "hunter2",
};

describe("POST /auth/signup", () => {
  it("creates the account and signs straight into it", async () => {
    const res = await request(app()).post("/auth/signup").send(validSignup);
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.username).toBe("yogesh_r");
  });

  it("stores the account in the database", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    expect(h.db.users).toHaveLength(1);
  });

  it("lowercases the email on the way in", async () => {
    await request(app()).post("/auth/signup").send({ ...validSignup, email: "YOGESH@Example.COM" });
    expect(h.db.users[0].email).toBe("yogesh@example.com");
  });

  it("never sends the password back, hashed or otherwise", async () => {
    const res = await request(app()).post("/auth/signup").send(validSignup);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain("hunter2");
    expect(body).not.toContain("passwordHash");
  });

  it("hashes the password rather than storing it", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    expect(h.db.users[0].passwordHash).not.toBe("hunter2");
    expect(h.db.users[0].passwordHash).toEqual(expect.any(String));
  });

  it("leaves the email unverified — nothing proved it", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    expect(h.db.users[0].emailVerified).toBe(false);
  });

  it("starts the account with no role chosen", async () => {
    const res = await request(app()).post("/auth/signup").send(validSignup);
    expect(res.body.user.role).toBeNull();
  });

  it("hands the platform to the first account on an empty database", async () => {
    const res = await request(app()).post("/auth/signup").send(validSignup);
    expect(res.body.user.isAdmin).toBe(true);
  });

  it("does not hand it to the second", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, username: "second", email: "second@example.com" });
    expect(res.body.user.isAdmin).toBe(false);
  });

  it("mints a session that /auth/me accepts", async () => {
    const signup = await request(app()).post("/auth/signup").send(validSignup);
    const me = await request(app()).get("/auth/me").set(bearer(signup.body.token));
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe("yogesh_r");
  });

  const rejected: [string, Record<string, unknown>, string][] = [
    ["a username under 3 characters", { username: "ab" }, "Username needs at least 3 characters."],
    ["an empty username", { username: "" }, "Username needs at least 3 characters."],
    ["a username of only spaces", { username: "   " }, "Username needs at least 3 characters."],
    ["a missing username", { username: undefined }, "Username needs at least 3 characters."],
    ["a username with a space", { username: "yogesh r" }, "Usernames can use letters, numbers, dots, dashes and underscores."],
    ["a username with an @", { username: "yogesh@r" }, "Usernames can use letters, numbers, dots, dashes and underscores."],
    ["a username with a slash", { username: "yogesh/r" }, "Usernames can use letters, numbers, dots, dashes and underscores."],
    ["a username with a quote", { username: "yogesh'r" }, "Usernames can use letters, numbers, dots, dashes and underscores."],
    ["an email with no @", { email: "yogeshexample.com" }, "Enter a valid email address."],
    ["an email with no domain dot", { email: "yogesh@example" }, "Enter a valid email address."],
    ["an email with a space", { email: "yogesh @example.com" }, "Enter a valid email address."],
    ["an empty email", { email: "" }, "Enter a valid email address."],
    ["a missing email", { email: undefined }, "Enter a valid email address."],
    ["a password under 6 characters", { password: "abc", confirmPassword: "abc" }, "Password must be at least 6 characters."],
    ["an empty password", { password: "", confirmPassword: "" }, "Password must be at least 6 characters."],
    ["a missing password", { password: undefined, confirmPassword: undefined }, "Password must be at least 6 characters."],
    ["mismatched passwords", { confirmPassword: "hunter3" }, "Those two passwords don't match."],
  ];

  it.each(rejected)("rejects %s", async (_label, patch, message) => {
    const res = await request(app()).post("/auth/signup").send({ ...validSignup, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(message);
  });

  it.each(rejected)("creates nothing when it rejects %s", async (_label, patch) => {
    await request(app()).post("/auth/signup").send({ ...validSignup, ...patch });
    expect(h.db.users).toHaveLength(0);
  });

  it("accepts a username with dots, dashes and underscores", async () => {
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, username: "yo.ge-sh_r1" });
    expect(res.status).toBe(201);
  });

  it("accepts a signup with no confirmPassword field at all", async () => {
    const { confirmPassword: _drop, ...noConfirm } = validSignup;
    const res = await request(app()).post("/auth/signup").send(noConfirm);
    expect(res.status).toBe(201);
  });

  it("refuses a username somebody already holds", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, email: "other@example.com" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("That username is taken.");
  });

  it("refuses a taken username whatever the casing", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, username: "YOGESH_R", email: "other@example.com" });
    expect(res.status).toBe(409);
  });

  it("refuses an email address somebody already registered", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, username: "different" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("That email is already registered.");
  });

  it("refuses a taken email whatever the casing", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, username: "different", email: "YOGESH@EXAMPLE.COM" });
    expect(res.status).toBe(409);
  });

  it("ignores an isAdmin flag smuggled in the body", async () => {
    await request(app()).post("/auth/signup").send(validSignup);
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, username: "sneak", email: "sneak@example.com", isAdmin: true });
    expect(res.body.user.isAdmin).toBe(false);
  });

  it("ignores a walletBalance smuggled in the body", async () => {
    const res = await request(app())
      .post("/auth/signup")
      .send({ ...validSignup, walletBalance: 999999 });
    expect(res.body.user.walletBalance ?? 0).toBe(0);
  });

  it("ignores a role smuggled in the body", async () => {
    const res = await request(app()).post("/auth/signup").send({ ...validSignup, role: "admin" });
    expect(res.body.user.role).toBeNull();
  });

  it("trims whitespace around the username", async () => {
    await request(app()).post("/auth/signup").send({ ...validSignup, username: "  spaced  " });
    expect(h.db.users[0].username).toBe("spaced");
  });
});

/* ------------------------------------------------------------------ */
/* Signing in with a password                                          */
/* ------------------------------------------------------------------ */

describe("POST /auth/login", () => {
  it("signs in with the username", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "hunter2" });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
  });

  it("signs in with the email address", async () => {
    h.db.users.push(passwordUser({ email: "yogesh@example.com" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "yogesh@example.com", password: "hunter2" });
    expect(res.status).toBe(200);
  });

  it("signs in with the phone number", async () => {
    h.db.users.push(passwordUser({ phone: "9876543210" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "9876543210", password: "hunter2" });
    expect(res.status).toBe(200);
  });

  it("treats the username case-insensitively", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "YOGESH_R", password: "hunter2" });
    expect(res.status).toBe(200);
  });

  it("treats the email case-insensitively", async () => {
    h.db.users.push(passwordUser({ email: "yogesh@example.com" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "YOGESH@EXAMPLE.COM", password: "hunter2" });
    expect(res.status).toBe(200);
  });

  it("rejects the wrong password", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "wrong" });
    expect(res.status).toBe(401);
  });

  it("rejects an account that does not exist", async () => {
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "nobody", password: "hunter2" });
    expect(res.status).toBe(401);
  });

  it("says the same thing for a bad password and a missing account", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const wrongPassword = await request(app())
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "wrong" });
    const noAccount = await request(app())
      .post("/auth/login")
      .send({ identifier: "ghost", password: "hunter2" });
    expect(wrongPassword.body.error).toBe(noAccount.body.error);
  });

  it("rejects an account that has no password set", async () => {
    h.db.users.push(makeUser({ username: "googleonly", passwordHash: null }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "googleonly", password: "hunter2" });
    expect(res.status).toBe(401);
  });

  it("rejects an empty password against a passwordless account", async () => {
    h.db.users.push(makeUser({ username: "googleonly", passwordHash: null }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "googleonly", password: "" });
    expect(res.status).toBe(401);
  });

  it("refuses a banned account with 403", async () => {
    h.db.users.push(passwordUser({ username: "bad", banned: true, banReason: "Spam" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "bad", password: "hunter2" });
    expect(res.status).toBe(403);
    expect(res.body.banned).toBe(true);
  });

  it("names the ban reason", async () => {
    h.db.users.push(passwordUser({ username: "bad", banned: true, banReason: "Spam" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "bad", password: "hunter2" });
    expect(res.body.error).toContain("Spam");
  });

  it("never returns the password hash", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "hunter2" });
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
  });

  it("records the moment of the last sign-in", async () => {
    const user = passwordUser({ username: "yogesh_r" });
    h.db.users.push(user);
    await request(app()).post("/auth/login").send({ identifier: "yogesh_r", password: "hunter2" });
    expect(user.lastLoginAt).toEqual(expect.any(String));
  });

  it("adds a session row to the account", async () => {
    const user = passwordUser({ username: "yogesh_r" });
    h.db.users.push(user);
    await request(app()).post("/auth/login").send({ identifier: "yogesh_r", password: "hunter2" });
    expect(user.sessions).toHaveLength(1);
  });

  it("issues a different token on each sign-in", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const first = await request(app()).post("/auth/login").send({ identifier: "yogesh_r", password: "hunter2" });
    const second = await request(app()).post("/auth/login").send({ identifier: "yogesh_r", password: "hunter2" });
    expect(first.body.token).not.toBe(second.body.token);
  });

  it.each([
    ["a missing identifier", { identifier: undefined }],
    ["an empty identifier", { identifier: "" }],
    ["a missing password", { password: undefined }],
  ])("rejects %s", async (_label, patch) => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app())
      .post("/auth/login")
      .send({ identifier: "yogesh_r", password: "hunter2", ...patch });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("rejects an entirely empty body", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app()).post("/auth/login").send({});
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("rejects a request with no body at all", async () => {
    h.db.users.push(passwordUser({ username: "yogesh_r" }));
    const res = await request(app()).post("/auth/login");
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});

/* ------------------------------------------------------------------ */
/* The session itself                                                  */
/* ------------------------------------------------------------------ */

describe("GET /auth/me", () => {
  it("returns the signed-in account", async () => {
    const user = makeUser({ username: "yogesh_r" });
    h.db.users.push(user);
    const res = await request(app()).get("/auth/me").set(bearer(sessionFor(user)));
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe("yogesh_r");
  });

  it("refuses a request with no token", async () => {
    const res = await request(app()).get("/auth/me");
    expect(res.status).toBe(401);
  });

  it("refuses a made-up bearer token", async () => {
    h.db.users.push(makeUser());
    const res = await request(app()).get("/auth/me").set(bearer("tok_not_a_real_session"));
    expect(res.status).toBe(401);
  });

  it("refuses an expired session", async () => {
    const user = makeUser();
    user.sessions = [{
      token: "tok_expired",
      device: "old",
      createdAt: new Date(Date.now() - 60 * 86400000).toISOString(),
      expiresAt: new Date(Date.now() - 86400000).toISOString(),
    }];
    h.db.users.push(user);
    const res = await request(app()).get("/auth/me").set(bearer("tok_expired"));
    expect(res.status).toBe(401);
  });

  it("refuses a banned account even with a valid token", async () => {
    const user = makeUser({ banned: true, banReason: "Spam" });
    h.db.users.push(user);
    const res = await request(app()).get("/auth/me").set(bearer(sessionFor(user)));
    expect(res.status).toBe(403);
  });

  it("never returns the password hash", async () => {
    const user = makeUser({ passwordHash: "$2a$10$notreal" });
    h.db.users.push(user);
    const res = await request(app()).get("/auth/me").set(bearer(sessionFor(user)));
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
  });

  it("never returns the session token list", async () => {
    const user = makeUser();
    h.db.users.push(user);
    const token = sessionFor(user);
    const res = await request(app()).get("/auth/me").set(bearer(token));
    expect(JSON.stringify(res.body)).not.toContain(token);
  });

  it.each([
    ["a malformed header", "NotBearer abc"],
    ["an empty bearer", "Bearer "],
    ["a bare token with no scheme", "tok_whatever"],
  ])("refuses %s", async (_label, header) => {
    h.db.users.push(makeUser());
    const res = await request(app()).get("/auth/me").set({ Authorization: header });
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/logout", () => {
  it("accepts a signed-in request", async () => {
    const user = makeUser();
    h.db.users.push(user);
    const res = await request(app()).post("/auth/logout").set(bearer(sessionFor(user)));
    expect(res.status).toBe(200);
  });

  it("makes the token stop working", async () => {
    const user = makeUser();
    h.db.users.push(user);
    const token = sessionFor(user);
    await request(app()).post("/auth/logout").set(bearer(token));
    const after = await request(app()).get("/auth/me").set(bearer(token));
    expect(after.status).toBe(401);
  });

  it("leaves the account's other sessions alone", async () => {
    const user = makeUser();
    h.db.users.push(user);
    const phone = sessionFor(user, "phone");
    const laptop = sessionFor(user, "laptop");
    await request(app()).post("/auth/logout").set(bearer(laptop));
    const still = await request(app()).get("/auth/me").set(bearer(phone));
    expect(still.status).toBe(200);
  });

  it("refuses an unauthenticated logout", async () => {
    const res = await request(app()).post("/auth/logout");
    expect(res.status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
/* Choosing a role                                                     */
/* ------------------------------------------------------------------ */

describe("POST /auth/role", () => {
  it.each(["poster", "acceptor", "both"])("accepts the role %s", async (role) => {
    const user = makeUser({ role: null, verification: { status: "not_required", licences: [] } });
    h.db.users.push(user);
    const res = await request(app()).post("/auth/role").set(bearer(sessionFor(user))).send({ role });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe(role);
  });

  it.each([
    ["admin", "admin"],
    ["an empty string", ""],
    ["a number", 42],
    ["null", null],
    ["POSTER in capitals", "POSTER"],
  ])("rejects %s as a role", async (_label, role) => {
    const user = makeUser({ role: null });
    h.db.users.push(user);
    const res = await request(app()).post("/auth/role").set(bearer(sessionFor(user))).send({ role });
    expect(res.status).toBe(400);
  });

  it("sends a poster straight through without verification", async () => {
    const user = makeUser({ role: null, verification: { status: "not_required", licences: [] } });
    h.db.users.push(user);
    const res = await request(app())
      .post("/auth/role").set(bearer(sessionFor(user))).send({ role: "poster" });
    expect(res.body.user.verification.status).toBe("not_required");
  });

  it.each(["acceptor", "both"])("asks a %s for their details first", async (role) => {
    const user = makeUser({ role: null, verification: { status: "not_required", licences: [] } });
    h.db.users.push(user);
    const res = await request(app()).post("/auth/role").set(bearer(sessionFor(user))).send({ role });
    expect(res.body.user.verification.status).toBe("details_required");
  });

  it("does not re-ask someone already approved", async () => {
    const user = makeUser({ role: null, verification: { status: "approved", licences: [] } });
    h.db.users.push(user);
    const res = await request(app())
      .post("/auth/role").set(bearer(sessionFor(user))).send({ role: "acceptor" });
    expect(res.body.user.verification.status).toBe("approved");
  });

  it("refuses an unauthenticated role change", async () => {
    const res = await request(app()).post("/auth/role").send({ role: "poster" });
    expect(res.status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
/* The LAN account switcher                                            */
/* ------------------------------------------------------------------ */

describe("GET /auth/accounts", () => {
  it("lists everyone on the server", async () => {
    h.db.users.push(makeUser({ username: "one" }), makeUser({ username: "two" }));
    const res = await request(app()).get("/auth/accounts");
    expect(res.body.accounts).toHaveLength(2);
  });

  it("returns an empty list on a fresh database", async () => {
    const res = await request(app()).get("/auth/accounts");
    expect(res.body.accounts).toEqual([]);
  });

  it("never includes an email address", async () => {
    h.db.users.push(makeUser({ email: "private@example.com" }));
    const res = await request(app()).get("/auth/accounts");
    expect(JSON.stringify(res.body)).not.toContain("private@example.com");
  });

  it("never includes a phone number", async () => {
    h.db.users.push(makeUser({ phone: "9876543210" }));
    const res = await request(app()).get("/auth/accounts");
    expect(JSON.stringify(res.body)).not.toContain("9876543210");
  });

  it("never includes a password hash", async () => {
    h.db.users.push(makeUser({ passwordHash: "$2a$10$notreal" }));
    const res = await request(app()).get("/auth/accounts");
    expect(JSON.stringify(res.body)).not.toContain("$2a$10$notreal");
  });

  it("never includes a session token", async () => {
    const user = makeUser();
    h.db.users.push(user);
    const token = sessionFor(user);
    const res = await request(app()).get("/auth/accounts");
    expect(JSON.stringify(res.body)).not.toContain(token);
  });

  it("says who is banned", async () => {
    h.db.users.push(makeUser({ username: "bad", banned: true }));
    const res = await request(app()).get("/auth/accounts");
    expect(res.body.accounts[0].banned).toBe(true);
  });

  it("says who is an admin", async () => {
    h.db.users.push(makeUser({ username: "boss", isAdmin: true }));
    const res = await request(app()).get("/auth/accounts");
    expect(res.body.accounts[0].isAdmin).toBe(true);
  });
});

describe("POST /auth/session", () => {
  it("mints a working session for any account id", async () => {
    const user = makeUser();
    h.db.users.push(user);
    const res = await request(app()).post("/auth/session").send({ userId: user.id });
    expect(res.status).toBe(200);
    const me = await request(app()).get("/auth/me").set(bearer(res.body.token));
    expect(me.body.user.id).toBe(user.id);
  });

  it("switches identity: a second session is a different account", async () => {
    const one = makeUser({ username: "one" });
    const two = makeUser({ username: "two" });
    h.db.users.push(one, two);
    const first = await request(app()).post("/auth/session").send({ userId: one.id });
    const second = await request(app()).post("/auth/session").send({ userId: two.id });
    expect(first.body.user.id).not.toBe(second.body.user.id);
  });

  it("404s on an account that does not exist", async () => {
    const res = await request(app()).post("/auth/session").send({ userId: "usr_nope" });
    expect(res.status).toBe(404);
  });

  it.each([
    ["a missing userId", {}],
    ["an empty userId", { userId: "" }],
    ["a null userId", { userId: null }],
  ])("404s on %s", async (_label, body) => {
    h.db.users.push(makeUser());
    const res = await request(app()).post("/auth/session").send(body);
    expect(res.status).toBe(404);
  });

  it("records the sign-in time", async () => {
    const user = makeUser();
    h.db.users.push(user);
    await request(app()).post("/auth/session").send({ userId: user.id });
    expect(user.lastLoginAt).toEqual(expect.any(String));
  });
});

/* ------------------------------------------------------------------ */
/* Sign in with Google                                                 */
/* ------------------------------------------------------------------ */

describe("POST /auth/google", () => {
  it("refuses with 501 when Google is not configured", async () => {
    const res = await request(app()).post("/auth/google").send({ credential: "anything" });
    expect(res.status).toBe(501);
  });

  it("explains that the server is not set up for it", async () => {
    const res = await request(app()).post("/auth/google").send({ credential: "anything" });
    expect(res.body.error).toBe("Google sign-in is not set up on this server.");
  });

  it("creates no account when it is switched off", async () => {
    await request(app()).post("/auth/google").send({ credential: "anything" });
    expect(h.db.users).toHaveLength(0);
  });

  describe("once a client id is configured", () => {
    beforeEach(() => {
      process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    });

    it.each([
      ["a token that is not a JWT", "not.a.jwt.at.all"],
      ["a token with too few segments", "onlyone"],
      ["a two-segment token", "two.segments"],
      ["an empty credential", ""],
    ])("rejects %s", async (_label, credential) => {
      const res = await request(app()).post("/auth/google").send({ credential });
      expect(res.status).toBe(401);
    });

    it("rejects a missing credential", async () => {
      const res = await request(app()).post("/auth/google").send({});
      expect(res.status).toBe(401);
    });

    it("never accepts an unsigned token that merely claims the right address", async () => {
      const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "made-up" })).toString("base64url");
      const payload = Buffer.from(JSON.stringify({
        aud: "test-client.apps.googleusercontent.com",
        iss: "https://accounts.google.com",
        email: "victim@example.com",
        email_verified: true,
        sub: "1234",
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
      })).toString("base64url");
      const forged = `${header}.${payload}.${Buffer.from("not-a-signature").toString("base64url")}`;
      const res = await request(app()).post("/auth/google").send({ credential: forged });
      expect(res.status).toBe(401);
      expect(h.db.users).toHaveLength(0);
    });

    it("rejects an alg=none token outright", async () => {
      const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
      const payload = Buffer.from(JSON.stringify({ email: "victim@example.com", sub: "1" })).toString("base64url");
      const res = await request(app()).post("/auth/google").send({ credential: `${header}.${payload}.` });
      expect(res.status).toBe(401);
    });
  });
});

/* ------------------------------------------------------------------ */
/* One-time codes                                                      */
/* ------------------------------------------------------------------ */

describe("POST /auth/request-otp", () => {
  it("issues a code for a valid phone number", async () => {
    const res = await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    expect(res.status).toBe(200);
    expect(h.db.otps).toHaveLength(1);
  });

  it.each([
    ["a number starting with 5", "5876543210"],
    ["a number that is too short", "98765"],
    ["letters", "abcdefghij"],
    ["an empty string", ""],
  ])("rejects %s", async (_label, phone) => {
    const res = await request(app()).post("/auth/request-otp").send({ phone });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("stores a six-digit code", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    expect(h.db.otps[0].code).toMatch(/^\d{6}$/);
  });

  it("gives the code an expiry", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    expect(new Date(h.db.otps[0].expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("starts the code unconsumed with no attempts", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    expect(h.db.otps[0].consumed).toBe(false);
    expect(h.db.otps[0].attempts).toBe(0);
  });

  it("holds a second request back behind the cooldown", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    const res = await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});

describe("POST /auth/verify-otp", () => {
  it("rejects a code that was never issued", async () => {
    const res = await request(app())
      .post("/auth/verify-otp")
      .send({ phone: "9876543210", code: "000000" });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("rejects the wrong code", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    const wrong = h.db.otps[0].code === "111111" ? "222222" : "111111";
    const res = await request(app())
      .post("/auth/verify-otp")
      .send({ phone: "9876543210", code: wrong });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("counts a failed attempt against the code", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    const wrong = h.db.otps[0].code === "111111" ? "222222" : "111111";
    await request(app()).post("/auth/verify-otp").send({ phone: "9876543210", code: wrong });
    expect(h.db.otps[0].attempts).toBeGreaterThan(0);
  });

  it("accepts the code that was actually issued", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    const res = await request(app())
      .post("/auth/verify-otp")
      .send({ phone: "9876543210", code: h.db.otps[0].code });
    expect(res.status).toBe(200);
  });

  it("burns the code so it cannot be replayed", async () => {
    await request(app()).post("/auth/request-otp").send({ phone: "9876543210" });
    const code = h.db.otps[0].code;
    await request(app()).post("/auth/verify-otp").send({ phone: "9876543210", code });
    const replay = await request(app())
      .post("/auth/verify-otp")
      .send({ phone: "9876543210", code });
    expect(replay.status).toBeGreaterThanOrEqual(400);
  });
});

/* ------------------------------------------------------------------ */
/* createSession, directly                                             */
/* ------------------------------------------------------------------ */

describe("createSession", () => {
  it("returns a token string", () => {
    const user = makeUser();
    expect(createSession(user, "vitest")).toEqual(expect.any(String));
  });

  it("appends the session to the account", () => {
    const user = makeUser();
    createSession(user, "vitest");
    expect(user.sessions).toHaveLength(1);
  });

  it("records the device it was minted for", () => {
    const user = makeUser();
    createSession(user, "a-laptop");
    expect(user.sessions[0].device).toBe("a-laptop");
  });

  it("dates the session into the future", () => {
    const user = makeUser();
    createSession(user, "vitest");
    expect(new Date(user.sessions[0].expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("drops sessions that already expired", () => {
    const user = makeUser();
    user.sessions = [{
      token: "tok_old",
      device: "old",
      createdAt: new Date(Date.now() - 60 * 86400000).toISOString(),
      expiresAt: new Date(Date.now() - 86400000).toISOString(),
    }];
    createSession(user, "vitest");
    expect(user.sessions.map((s: any) => s.token)).not.toContain("tok_old");
  });

  it("keeps sessions that are still live", () => {
    const user = makeUser();
    const live = sessionFor(user, "phone");
    createSession(user, "laptop");
    expect(user.sessions.map((s: any) => s.token)).toContain(live);
  });

  it("never mints the same token twice", () => {
    const user = makeUser();
    const tokens = new Set(Array.from({ length: 25 }, () => createSession(user, "vitest")));
    expect(tokens.size).toBe(25);
  });
});

/* ------------------------------------------------------------------ */
/* Location                                                            */
/* ------------------------------------------------------------------ */

describe("POST /auth/location", () => {
  it("saves a coordinate pair", async () => {
    const user = makeUser({ location: null });
    h.db.users.push(user);
    const res = await request(app())
      .post("/auth/location").set(bearer(sessionFor(user)))
      .send({ lat: IN_RADIUS.lat, lng: IN_RADIUS.lng });
    expect(res.status).toBe(200);
    expect(user.location).toBeTruthy();
  });

  it("refuses an unauthenticated update", async () => {
    const res = await request(app()).post("/auth/location").send({ lat: 12.9, lng: 77.5 });
    expect(res.status).toBe(401);
  });

  /**
   * Every one of these used to be stored verbatim, and each of them puts the
   * account somewhere no task will ever be — so the feed goes quiet and stays
   * quiet, with nothing on screen explaining why.
   */
  const impossible: [string, number, number][] = [
    ["Null Island, the signature of a failed GPS read", 0, 0],
    ["a latitude past the north pole", 91, 77.5],
    ["a latitude past the south pole", -91, 77.5],
    ["a longitude past the date line", 12.9, 181],
    ["a longitude before the date line", 12.9, -181],
    ["an infinite latitude", Infinity, 77.5],
    ["a NaN longitude", 12.9, NaN],
  ];

  it.each(impossible)("rejects %s", async (_label, lat, lng) => {
    const user = makeUser({ location: null });
    h.db.users.push(user);
    const res = await request(app())
      .post("/auth/location").set(bearer(sessionFor(user))).send({ lat, lng });
    expect(res.status).toBe(400);
  });

  it.each(impossible)("stores nothing when it rejects %s", async (_label, lat, lng) => {
    const user = makeUser({ location: null });
    h.db.users.push(user);
    await request(app()).post("/auth/location").set(bearer(sessionFor(user))).send({ lat, lng });
    expect(user.location).toBeNull();
  });

  it("does not overwrite a good location with a bad one", async () => {
    const user = makeUser({ location: { ...IN_RADIUS } });
    h.db.users.push(user);
    await request(app())
      .post("/auth/location").set(bearer(sessionFor(user))).send({ lat: 0, lng: 0 });
    expect(user.location.lat).toBe(IN_RADIUS.lat);
  });

  it("accepts the edges of the map", async () => {
    const user = makeUser({ location: null });
    h.db.users.push(user);
    const res = await request(app())
      .post("/auth/location").set(bearer(sessionFor(user))).send({ lat: 90, lng: 180 });
    expect(res.status).toBe(200);
  });
});
