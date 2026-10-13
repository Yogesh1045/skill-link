/**
 * Phone + OTP authentication.
 *
 * The blueprint's rule is "one phone number, one account" — so the phone number
 * is the identity, the OTP proves the person holds it, and registering a second
 * account against a number that already exists is impossible by construction.
 *
 * There is no SMS gateway on a laptop, so the code is generated here, printed to
 * this terminal, and mirrored into the admin console's OTP log. That is the only
 * shortcut: everything else (expiry, attempt limits, resend cooldown, hashing)
 * behaves the way a production flow would.
 */
import bcrypt from "bcryptjs";
import { db, find, filter, insert, byId, save } from "./store.js";
import { id, token, otpCode, now } from "./util.js";
import { deliverOtp, smsEnabled, printOtp } from "./sms.js";
import { deliverOtpEmail, emailEnabled } from "./email.js";

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 30 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const normalisePhone = (raw) => String(raw ?? "").replace(/\D/g, "").slice(-10);

export const isValidPhone = (phone) => /^[6-9]\d{9}$/.test(phone);

export const userByPhone = (phone) => find("users", (u) => phone && u.phone === phone);

/**
 * The other identity. Addresses are stored lowercased, but never trust that.
 *
 * The empty-string guard matters: without it, looking up "" would match any
 * account that happens to have no address on it.
 */
export const userByEmail = (email) => {
  const key = String(email ?? "").trim().toLowerCase();
  return key ? find("users", (u) => (u.email ?? "").toLowerCase() === key) : null;
};

/** Whichever of the two a request arrived with. */
export const userForSubject = ({ phone = null, email = null } = {}) =>
  (phone ? userByPhone(phone) : null) ?? (email ? userByEmail(email) : null);

/* ------------------------------------------------------------------ */
/* OTP                                                                 */
/* ------------------------------------------------------------------ */
/**
 * Who a code was issued to.
 *
 * Until now that was always a phone number, because a phone number was the only
 * way to exist here. The website can now start from an email address nobody has
 * registered yet, so a code has to be able to belong to an address instead —
 * `{ phone }` or `{ email }`, never both, and never neither.
 */
const subjectOf = ({ phone = null, email = null } = {}) => ({
  phone: phone || null,
  email: phone ? null : (email ? String(email).trim().toLowerCase() : null),
});

const describeSubject = (subject) => subject.phone ?? subject.email ?? "unknown";

/** Matches the open code belonging to one subject, and nobody else's. */
const belongsTo = (record, subject) =>
  subject.phone ? record.phone === subject.phone : !record.phone && record.email === subject.email;

/**
 * Generates a code for a subject and pushes it down every channel available.
 *
 * `deliverTo` is the address the code is mailed to, and it is the caller's job
 * to be careful about it. For a phone-number subject it must come from the
 * account already bound to that number, never from whatever the caller typed:
 * the number is the identity, and if an arbitrary address could be named at
 * request time, anyone could ask for a code on someone else's number and have
 * it mailed to themselves.
 *
 * An email subject is the one case where the typed address is the right one —
 * there, the address IS the identity being claimed, and the code going to it is
 * the whole proof.
 */
export async function issueOtp(subjectish, purpose = "login", { deliverTo = null } = {}) {
  const subject = subjectOf(subjectish);
  if (!subject.phone && !subject.email) return { error: "Nothing to send a code to." };

  const mailTo = deliverTo ?? subject.email;

  const existing = filter("otps", (o) => belongsTo(o, subject) && !o.consumed).at(-1);
  if (existing && Date.now() - new Date(existing.createdAt).getTime() < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil(
      (RESEND_COOLDOWN_MS - (Date.now() - new Date(existing.createdAt).getTime())) / 1000,
    );
    return { error: `Please wait ${wait}s before requesting another code.`, retryAfter: wait };
  }

  // Any earlier code for this subject dies the moment a new one is issued.
  for (const o of filter("otps", (o) => belongsTo(o, subject) && !o.consumed)) o.consumed = true;

  const record = insert("otps", {
    id: id("otp"),
    phone: subject.phone,
    email: subject.email,
    code: otpCode(),
    purpose,
    attempts: 0,
    consumed: false,
    createdAt: now(),
    expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
  });

  // Keep the log bounded — the admin page only ever shows the recent tail.
  if (db.otps.length > 200) db.otps.splice(0, db.otps.length - 200);
  save();

  // Hand it to a real SMS gateway if one is configured; otherwise this prints
  // the code and the caller shows it on screen. An email subject has no number
  // to text, so that channel simply is not there.
  const willEmail = !!mailTo && emailEnabled();
  const sms = subject.phone
    ? await deliverOtp(subject.phone, record.code, { silent: willEmail })
    : { delivered: false, provider: "none" };
  const mail = willEmail
    ? await deliverOtpEmail(mailTo, record.code, purpose)
    : { delivered: false, provider: "none" };

  // Every channel went quiet — the terminal is the only way in, so print it.
  if (!sms.delivered && !mail.delivered && (willEmail || !subject.phone))
    printOtp(describeSubject(subject), record.code, willEmail ? "Email failed — use this code" : "No provider — shown on screen");

  // One real delivery is enough to stop echoing the code back over the wire and
  // to mask it in the admin log.
  record.delivered = sms.delivered || mail.delivered;
  record.channels = [sms.delivered && "sms", mail.delivered && "email"].filter(Boolean);
  save();

  return { otp: record, delivery: { sms, email: mail, delivered: record.delivered } };
}

/**
 * Resolves the opaque handle handed out when someone signs in by email.
 *
 * Signing in that way must not echo the account's phone number back to an
 * unauthenticated caller — knowing an address would otherwise reveal the number
 * behind it — so the client holds this id instead and we look the subject up.
 */
export function subjectForChallenge(challengeId) {
  if (!challengeId) return null;
  const record = db.otps.find(
    (o) => o.id === challengeId && !o.consumed && o.purpose !== "signup-ticket",
  );
  return record ? { phone: record.phone ?? null, email: record.email ?? null } : null;
}

export function verifyOtp(subjectish, code) {
  const subject = subjectOf(subjectish);
  if (!subject.phone && !subject.email) return { error: "Request a code first." };

  const record = filter("otps", (o) => belongsTo(o, subject) && !o.consumed).at(-1);
  if (!record) return { error: "Request a code first." };
  if (new Date(record.expiresAt).getTime() < Date.now()) {
    record.consumed = true;
    save();
    return { error: "That code expired. Send a new one." };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    record.consumed = true;
    save();
    return { error: "Too many wrong attempts. Send a new code." };
  }
  if (record.code !== String(code).trim()) {
    record.attempts += 1;
    save();
    return { error: "That code doesn't match. Try again.", attemptsLeft: OTP_MAX_ATTEMPTS - record.attempts };
  }

  record.consumed = true;
  record.verifiedAt = now();
  save();
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Passwords                                                           */
/* ------------------------------------------------------------------ */

export const hashPassword = (plain) => bcrypt.hashSync(plain, 10);
export const checkPassword = (plain, hash) => !!hash && bcrypt.compareSync(plain, hash);

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

export function createSession(user, device = "unknown") {
  const session = {
    token: token(),
    device,
    createdAt: now(),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  };
  user.sessions = [...(user.sessions ?? []).filter((s) => new Date(s.expiresAt) > new Date()), session];
  save();
  return session.token;
}

export function userForToken(bearer) {
  if (!bearer) return null;
  for (const user of db.users) {
    const session = (user.sessions ?? []).find((s) => s.token === bearer);
    if (!session) continue;
    if (new Date(session.expiresAt).getTime() < Date.now()) return null;
    return user;
  }
  return null;
}

export function destroySession(user, bearer) {
  if (!user) return;
  user.sessions = (user.sessions ?? []).filter((s) => s.token !== bearer);
  save();
}

/* ------------------------------------------------------------------ */
/* Express middleware                                                  */
/* ------------------------------------------------------------------ */

function bearerOf(req) {
  const header = req.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

/** Attaches req.user when a valid token is present; never rejects. */
export function attachUser(req, _res, next) {
  req.bearer = bearerOf(req);
  req.user = userForToken(req.bearer);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
  if (req.user.banned)
    return res.status(403).json({ error: `Account banned: ${req.user.banReason ?? "policy violation"}`, banned: true });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
  if (!req.user.isAdmin) return res.status(403).json({ error: "Admins only." });
  next();
}

/** The very first account on a fresh database is the owner of the platform. */
export const shouldBeAdmin = (phone) =>
  db.users.length === 0 || (process.env.SKILLLINK_ADMIN_PHONE ?? "") === phone;

export { byId };
