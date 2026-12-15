/**
 * Razorpay payments.
 *
 * The point of this module is that the dummy gateway and the real one take the
 * *same* path through verification. An order is created, a payment comes back
 * carrying an order id, a payment id and a signature, and that signature is
 * checked with HMAC-SHA256 before a single rupee touches the ledger. Swapping
 * the dummy for a real account is adding two values to server/.env — no code
 * changes, and nothing downstream can tell the difference.
 *
 * Three modes, decided by what is in the environment:
 *
 *   dummy   no keys at all. Orders and payments are minted here and signed
 *           with a local secret. Nothing leaves the machine and no money
 *           exists, but the flow, the shapes and the verification are real.
 *   test    rzp_test_… keys. Razorpay's own sandbox: real API, real checkout,
 *           test cards, no money.
 *   live    rzp_live_… keys. Real money. Nothing here treats it differently,
 *           which is the point — but see the note on idempotency below.
 */
import crypto from "node:crypto";

const KEY_ID = () => (process.env.RAZORPAY_KEY_ID ?? "").trim();
const KEY_SECRET = () => (process.env.RAZORPAY_KEY_SECRET ?? "").trim();

/**
 * The dummy mode's signing secret.
 *
 * Deliberately a fixed, obviously-fake string rather than a random one: it is
 * not protecting anything, and a value that changes on restart would silently
 * invalidate orders created a moment earlier.
 */
const DUMMY_SECRET = "dummy_secret_skill_link_not_a_real_key";
const DUMMY_KEY_ID = "rzp_dummy_skilllink";

export function paymentMode() {
  const id = KEY_ID();
  if (!id || !KEY_SECRET()) return "dummy";
  return id.startsWith("rzp_live_") ? "live" : "test";
}

export const isDummy = () => paymentMode() === "dummy";

/** What the browser needs to open a checkout. The key id is public by design. */
export function paymentConfig() {
  const mode = paymentMode();
  return {
    provider: "razorpay",
    mode,
    enabled: true,
    keyId: mode === "dummy" ? DUMMY_KEY_ID : KEY_ID(),
    currency: "INR",
    /** The browser uses this to decide whether to load Razorpay's script. */
    useRealCheckout: mode !== "dummy",
  };
}

const secretForSigning = () => (isDummy() ? DUMMY_SECRET : KEY_SECRET());

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

/**
 * Creates an order.
 *
 * Razorpay works in paise, not rupees, and getting that wrong is a factor of a
 * hundred in either direction — so the conversion happens here, once, and the
 * rest of the app only ever deals in rupees.
 */
export async function createOrder({ amountRupees, receipt, notes = {} }) {
  const amountPaise = Math.round(amountRupees * 100);

  if (isDummy()) {
    return {
      id: `order_dummy_${crypto.randomBytes(9).toString("hex")}`,
      amount: amountPaise,
      currency: "INR",
      receipt,
      status: "created",
      notes,
    };
  }

  const auth = Buffer.from(`${KEY_ID()}:${KEY_SECRET()}`).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt, notes }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.description ?? `Razorpay refused the order (${response.status}).`);
  }
  return payload;
}

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

/**
 * The only thing standing between a POST and free money.
 *
 * Razorpay signs `order_id|payment_id` with the key secret. Anyone can call
 * this endpoint with any numbers they like; only a caller who has been through
 * a real checkout can produce a signature that matches. Compared in constant
 * time, because a byte-by-byte comparison that bails early leaks the answer one
 * character at a time.
 */
export function verifyPaymentSignature({ orderId, paymentId, signature }) {
  if (!orderId || !paymentId || !signature) return false;

  const expected = crypto
    .createHmac("sha256", secretForSigning())
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  const given = Buffer.from(String(signature), "utf8");
  const mine = Buffer.from(expected, "utf8");
  if (given.length !== mine.length) return false;
  return crypto.timingSafeEqual(given, mine);
}

/* ------------------------------------------------------------------ */
/* The dummy checkout                                                  */
/* ------------------------------------------------------------------ */

/**
 * Mints a payment that will pass verification, for the dummy gateway only.
 *
 * This is the one function that must never exist in a real deployment, so it
 * refuses to run outside dummy mode rather than trusting the caller to check.
 * With real keys configured, the only way to produce a valid signature is to
 * actually pay.
 */
export function simulatePayment(orderId) {
  if (!isDummy()) {
    throw new Error("The simulated gateway is off: this server is configured with real Razorpay keys.");
  }

  const paymentId = `pay_dummy_${crypto.randomBytes(9).toString("hex")}`;
  const signature = crypto
    .createHmac("sha256", DUMMY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  return { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature };
}

/** Razorpay's published test cards, shown on the dummy checkout for realism. */
export const TEST_CARDS = [
  { number: "4111 1111 1111 1111", network: "Visa", outcome: "succeeds" },
  { number: "5267 3181 8797 5449", network: "Mastercard", outcome: "succeeds" },
  { number: "4000 0000 0000 0002", network: "Visa", outcome: "is declined" },
];
