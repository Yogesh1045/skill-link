/**
 * "Sign in with Google".
 *
 * The browser does the talking to Google and comes back holding an ID token — a
 * JWT that Google signed. This module's whole job is to decide whether that
 * token is genuine, because everything after it is trust: a verified token is
 * proof of an email address, and an email address is an account here.
 *
 * Like sms.js and email.js, this is off until it is configured. With no
 * GOOGLE_CLIENT_ID in server/.env the button never renders and these routes
 * refuse politely — nothing else in the app changes.
 *
 * There is no dependency for this on purpose. Verifying an RS256 JWT is a
 * base64url decode, a JWKS lookup and one crypto.verify call; node:crypto has
 * read JWKs natively since v15, so pulling in google-auth-library would buy
 * nothing but a supply chain.
 */
import crypto from "node:crypto";

/** Read per call so a client id added to .env needs only a server restart. */
export const googleClientId = () => (process.env.GOOGLE_CLIENT_ID ?? "").trim();

export const googleEnabled = () => !!googleClientId();

/** Google's published signing keys. Their kid rotates every few days. */
const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";

/** Who Google claims to be. Both spellings are current and both are valid. */
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/**
 * A little clock slack. Laptops drift, and rejecting a token because this
 * machine is four seconds ahead of Google is a support ticket, not security.
 */
const CLOCK_SKEW_S = 60;

/* ------------------------------------------------------------------ */
/* The key set                                                         */
/* ------------------------------------------------------------------ */

/**
 * Cached until Google's own Cache-Control says otherwise. Re-fetching the key
 * set on every sign-in would add a round trip to Google to a screen someone is
 * already waiting on, and the keys change a few times a week.
 */
let certs = { keys: [], expiresAt: 0 };

async function signingKeys({ force = false } = {}) {
  if (!force && certs.expiresAt > Date.now() && certs.keys.length) return certs.keys;

  const response = await fetch(CERTS_URL);
  if (!response.ok) throw new Error(`Google's key server answered ${response.status}.`);

  const payload = await response.json();
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1]);

  certs = {
    keys: payload.keys ?? [],
    // An hour is a safe floor when the header is missing or unparseable.
    expiresAt: Date.now() + (Number.isFinite(maxAge) ? maxAge : 3600) * 1000,
  };
  return certs.keys;
}

/* ------------------------------------------------------------------ */
/* The token                                                           */
/* ------------------------------------------------------------------ */

const decodeSegment = (segment) => JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));

/**
 * Verifies a Google ID token and returns what it asserts.
 *
 * Every check here is load-bearing, so none of them is optional:
 *
 *   signature  the token really came from Google and was not edited
 *   aud        it was minted for THIS app, not some other site that also
 *              uses Google sign-in — without this, a token issued to any
 *              other Google client would open an account here
 *   iss        Google issued it
 *   exp / iat  it is current
 *
 * Throws with a sentence worth showing a user; never returns a partial result.
 */
export async function verifyGoogleIdToken(credential) {
  if (!googleEnabled()) throw new Error("Google sign-in is not configured on this server.");

  const parts = String(credential ?? "").split(".");
  if (parts.length !== 3) throw new Error("That Google token is malformed.");

  const [rawHeader, rawPayload, rawSignature] = parts;

  let header;
  let payload;
  try {
    header = decodeSegment(rawHeader);
    payload = decodeSegment(rawPayload);
  } catch {
    throw new Error("That Google token could not be read.");
  }

  if (header.alg !== "RS256") throw new Error(`Unexpected token algorithm ${header.alg}.`);

  /**
   * Look the key up by kid, and if it is not there, fetch the set once more
   * before giving up — that is exactly what a key rotation looks like from
   * here, and it fixes itself.
   */
  let keys = await signingKeys();
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await signingKeys({ force: true });
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error("Google signed that token with a key we don't know.");

  const signed = Buffer.from(`${rawHeader}.${rawPayload}`);
  const signature = Buffer.from(rawSignature, "base64url");
  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });

  if (!crypto.verify("RSA-SHA256", signed, publicKey, signature))
    throw new Error("That Google token's signature is not valid.");

  if (payload.aud !== googleClientId())
    throw new Error("That Google token was issued for a different app.");

  if (!ISSUERS.includes(payload.iss)) throw new Error("That token was not issued by Google.");

  const seconds = Math.floor(Date.now() / 1000);
  if (Number(payload.exp) + CLOCK_SKEW_S < seconds) throw new Error("That Google sign-in expired. Try again.");
  if (Number(payload.iat) - CLOCK_SKEW_S > seconds) throw new Error("That Google token is not valid yet.");

  /**
   * An unverified address is worthless to us: the whole point is that Google
   * has already proved the person owns this inbox. Google only ever sends
   * email_verified false for some Workspace edge cases, but if it does, we
   * are not turning it into an identity.
   */
  if (!payload.email) throw new Error("That Google account has no email address on it.");
  if (payload.email_verified === false)
    throw new Error("That Google account's email address is not verified.");

  return {
    googleId: String(payload.sub),
    email: String(payload.email).trim().toLowerCase(),
    name: payload.name ? String(payload.name).trim() : null,
    picture: payload.picture ? String(payload.picture) : null,
  };
}
