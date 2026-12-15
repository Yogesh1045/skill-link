// @vitest-environment node
/**
 * SKILL LINK — functional tests: the wallet and the Razorpay top-up.
 *
 * These routes are the only place money enters the marketplace, so the rules
 * under test are the ones that stop it entering for free: a forged signature,
 * someone else's order, a replayed payment, an amount named by the browser, and
 * the dummy gateway left switched on next to real keys.
 */
import crypto from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
// @ts-ignore
import request from "supertest";
import { resetDb, storeApi, realtimeStub, makeUser, sessionFor, bearer, mount } from "../helpers/harness";

const h = vi.hoisted(() => {
  const db: any = {
    users: [], otps: [], tasks: [], applications: [], conversations: [], messages: [],
    reports: [], transactions: [], payments: [], teams: [], reviews: [], notifications: [], meta: {},
  };
  return { db };
});

vi.mock("../../backend/src/store.js", () => storeApi(h.db));
vi.mock("../../backend/src/realtime.js", () => realtimeStub());

const { default: userRoutes } = await import("../../backend/src/routes/users.js");
const { attachUser } = await import("../../backend/src/auth.js");

const app = () => mount(attachUser, { "/users": userRoutes });

function signedIn(over: Record<string, any> = {}) {
  const user = makeUser(over);
  h.db.users.push(user);
  return { user, auth: bearer(sessionFor(user)) };
}

async function order(auth: Record<string, string>, amount: number) {
  return request(app()).post("/users/me/wallet/razorpay/order").set(auth).send({ amount });
}

async function simulate(auth: Record<string, string>, orderId: string) {
  return request(app()).post("/users/me/wallet/razorpay/simulate").set(auth).send({ orderId });
}

async function verify(auth: Record<string, string>, body: Record<string, unknown>) {
  return request(app()).post("/users/me/wallet/razorpay/verify").set(auth).send(body);
}

/** Order → simulated checkout → verify, the whole happy path. */
async function payFor(auth: Record<string, string>, amount: number) {
  const o = await order(auth, amount);
  const p = await simulate(auth, o.body.orderId);
  return { order: o, payment: p.body, verified: await verify(auth, p.body) };
}

beforeEach(() => {
  resetDb(h.db);
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
});

afterEach(() => {
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
});

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

describe("GET /users/me/wallet/payment-config", () => {
  it("needs a session", async () => {
    const res = await request(app()).get("/users/me/wallet/payment-config");
    expect(res.status).toBe(401);
  });

  it("runs the dummy gateway when no keys are configured", async () => {
    const { auth } = signedIn();
    const res = await request(app()).get("/users/me/wallet/payment-config").set(auth);
    expect(res.body.mode).toBe("dummy");
    expect(res.body.useRealCheckout).toBe(false);
    expect(res.body.testCards.length).toBeGreaterThan(0);
  });

  it("switches to Razorpay's sandbox with test keys, without test cards", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_abc";
    process.env.RAZORPAY_KEY_SECRET = "s3cret";
    const { auth } = signedIn();
    const res = await request(app()).get("/users/me/wallet/payment-config").set(auth);
    expect(res.body).toMatchObject({ mode: "test", keyId: "rzp_test_abc", useRealCheckout: true });
    expect(res.body.testCards).toEqual([]);
  });

  it("reports live mode for live keys", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_live_abc";
    process.env.RAZORPAY_KEY_SECRET = "s3cret";
    const { auth } = signedIn();
    const res = await request(app()).get("/users/me/wallet/payment-config").set(auth);
    expect(res.body.mode).toBe("live");
  });

  it("never sends the key secret to the browser", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_abc";
    process.env.RAZORPAY_KEY_SECRET = "very-private-secret";
    const { auth } = signedIn();
    const res = await request(app()).get("/users/me/wallet/payment-config").set(auth);
    expect(JSON.stringify(res.body)).not.toContain("very-private-secret");
  });
});

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

describe("POST /users/me/wallet/razorpay/order", () => {
  it("needs a session", async () => {
    const res = await request(app()).post("/users/me/wallet/razorpay/order").send({ amount: 100 });
    expect(res.status).toBe(401);
  });

  it("records the order with the amount the server decided", async () => {
    const { user, auth } = signedIn();
    const res = await order(auth, 500);
    expect(res.status).toBe(200);
    expect(res.body.amountRupees).toBe(500);
    expect(h.db.payments).toHaveLength(1);
    expect(h.db.payments[0]).toMatchObject({
      id: res.body.orderId, userId: user.id, amountRupees: 500, status: "created", mode: "dummy",
    });
  });

  it("converts rupees to paise exactly once", async () => {
    const { auth } = signedIn();
    const res = await order(auth, 250);
    expect(res.body.amount).toBe(25000);
  });

  it("caps an absurd amount", async () => {
    const { auth } = signedIn();
    const res = await order(auth, 10_000_000);
    expect(res.body.amountRupees).toBe(200000);
  });

  it("credits nothing just for creating an order", async () => {
    const { user, auth } = signedIn();
    await order(auth, 500);
    expect(user.walletBalance).toBe(0);
  });

  it("reports a gateway refusal as 502, not a crash", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_abc";
    process.env.RAZORPAY_KEY_SECRET = "s3cret";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { description: "Authentication failed" } }), { status: 401 }),
    );
    const { auth } = signedIn();
    const res = await order(auth, 100);
    fetchMock.mockRestore();
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/Authentication failed/);
    expect(h.db.payments).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

describe("POST /users/me/wallet/razorpay/verify", () => {
  it("credits the wallet after a correctly signed payment", async () => {
    const { user, auth } = signedIn();
    const { verified } = await payFor(auth, 750);
    expect(verified.status).toBe(200);
    expect(verified.body.balance).toBe(750);
    expect(user.walletBalance).toBe(750);
    expect(h.db.payments[0].status).toBe("paid");
  });

  it("refuses a forged signature and credits nothing", async () => {
    const { user, auth } = signedIn();
    const o = await order(auth, 1000);
    const res = await verify(auth, {
      razorpay_order_id: o.body.orderId,
      razorpay_payment_id: "pay_made_up",
      razorpay_signature: "0".repeat(64),
    });
    expect(res.status).toBe(400);
    expect(user.walletBalance).toBe(0);
    expect(h.db.payments[0].status).toBe("failed");
  });

  it("refuses a signature that is missing entirely", async () => {
    const { user, auth } = signedIn();
    const o = await order(auth, 1000);
    const res = await verify(auth, { razorpay_order_id: o.body.orderId, razorpay_payment_id: "pay_x" });
    expect(res.status).toBe(400);
    expect(user.walletBalance).toBe(0);
  });

  it("refuses a valid payment for one order presented against another", async () => {
    const { user, auth } = signedIn();
    const cheap = await order(auth, 1);
    const dear = await order(auth, 100000);
    const paid = (await simulate(auth, cheap.body.orderId)).body;
    const res = await verify(auth, { ...paid, razorpay_order_id: dear.body.orderId });
    expect(res.status).toBe(400);
    expect(user.walletBalance).toBe(0);
  });

  it("ignores any amount the browser sends and uses the order's own", async () => {
    const { user, auth } = signedIn();
    const o = await order(auth, 10);
    const paid = (await simulate(auth, o.body.orderId)).body;
    await verify(auth, { ...paid, amount: 99999, amountRupees: 99999 });
    expect(user.walletBalance).toBe(10);
  });

  it("pays out once however many times the same payment is replayed", async () => {
    const { user, auth } = signedIn();
    const { payment } = await payFor(auth, 300);
    const again = await verify(auth, payment);
    await verify(auth, payment);
    expect(again.status).toBe(200);
    expect(again.body.alreadyCredited).toBe(true);
    expect(user.walletBalance).toBe(300);
    expect(h.db.transactions.filter((t: any) => t.type === "topup")).toHaveLength(1);
  });

  it("will not let another account cash someone else's payment", async () => {
    const owner = signedIn();
    const thief = signedIn();
    const o = await order(owner.auth, 500);
    const paid = (await simulate(owner.auth, o.body.orderId)).body;
    const res = await verify(thief.auth, paid);
    expect(res.status).toBe(403);
    expect(thief.user.walletBalance).toBe(0);
    expect(owner.user.walletBalance).toBe(0);
  });

  it("answers 404 for an order that does not exist", async () => {
    const { auth } = signedIn();
    const res = await verify(auth, {
      razorpay_order_id: "order_nope", razorpay_payment_id: "pay_x", razorpay_signature: "x",
    });
    expect(res.status).toBe(404);
  });

  it("accepts a real Razorpay signature made with the configured secret", async () => {
    const { user, auth } = signedIn();
    const o = await order(auth, 400); // created in dummy mode, as the record says
    // Now the server has real keys; the order record is what it trusts.
    process.env.RAZORPAY_KEY_ID = "rzp_test_abc";
    process.env.RAZORPAY_KEY_SECRET = "s3cret";
    const paymentId = "pay_real_123";
    const signature = crypto.createHmac("sha256", "s3cret")
      .update(`${o.body.orderId}|${paymentId}`).digest("hex");
    const res = await verify(auth, {
      razorpay_order_id: o.body.orderId, razorpay_payment_id: paymentId, razorpay_signature: signature,
    });
    expect(res.status).toBe(200);
    expect(user.walletBalance).toBe(400);
  });

  it("stops trusting dummy signatures once real keys are configured", async () => {
    const { user, auth } = signedIn();
    const o = await order(auth, 400);
    const paid = (await simulate(auth, o.body.orderId)).body;
    process.env.RAZORPAY_KEY_ID = "rzp_live_abc";
    process.env.RAZORPAY_KEY_SECRET = "s3cret";
    const res = await verify(auth, paid);
    expect(res.status).toBe(400);
    expect(user.walletBalance).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* The dummy gateway's off switch                                      */
/* ------------------------------------------------------------------ */

describe("the dummy gateway with real keys configured", () => {
  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = "rzp_live_abc";
    process.env.RAZORPAY_KEY_SECRET = "s3cret";
  });

  it("refuses to simulate a payment", async () => {
    const { user, auth } = signedIn();
    h.db.payments.push({ id: "order_live_1", userId: user.id, amountRupees: 500, status: "created" });
    const res = await simulate(auth, "order_live_1");
    expect(res.status).toBe(403);
  });

  it("turns the direct top-up off", async () => {
    const { user, auth } = signedIn();
    const res = await request(app()).post("/users/me/wallet/topup").set(auth).send({ amount: 5000 });
    expect(res.status).toBe(403);
    expect(user.walletBalance).toBe(0);
  });
});

describe("POST /users/me/wallet/razorpay/simulate", () => {
  it("will not simulate a payment on someone else's order", async () => {
    const owner = signedIn();
    const other = signedIn();
    const o = await order(owner.auth, 500);
    const res = await simulate(other.auth, o.body.orderId);
    expect(res.status).toBe(403);
  });

  it("still allows the direct top-up in dummy mode", async () => {
    const { user, auth } = signedIn();
    const res = await request(app()).post("/users/me/wallet/topup").set(auth).send({ amount: 200 });
    expect(res.status).toBe(200);
    expect(user.walletBalance).toBe(200);
  });
});
