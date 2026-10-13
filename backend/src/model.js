/**
 * Domain rules the blueprint spells out, in one place so the HTTP routes stay
 * thin: what a user looks like to other people, how strikes escalate into fines
 * and bans, and how ratings absorb lateness.
 */
import { db, byId, filter, insert, save } from "./store.js";
import { id, now, maskAadhaar, initialsOf, fuzzLocation, distanceKm, describeDistance } from "./util.js";

/* ------------------------------------------------------------------ */
/* Roles & verification                                                */
/* ------------------------------------------------------------------ */

export const ROLES = ["poster", "acceptor", "both"];

/**
 * Someone who wants to accept tasks needs the admin's blessing first — except
 * the admin, who would otherwise be waiting on themselves.
 */
export const canAcceptTasks = (user) =>
  !!user &&
  !user.banned &&
  (user.role === "acceptor" || user.role === "both") &&
  (user.verification?.status === "approved" || user.isAdmin);

export const canPostTasks = (user) => !!user && !user.banned;

/* ------------------------------------------------------------------ */
/* Strikes, fines, bans                                                */
/* ------------------------------------------------------------------ */

/**
 * "for a strike the acceptor may get fined for a minimum amount based on the
 * strikes the fine level gets increased" — three strikes ends the account.
 */
export const FINE_BY_STRIKE = [500, 1500, 3000];
export const MAX_STRIKES = 3;

export function fineForStrike(strikeNumber) {
  return FINE_BY_STRIKE[Math.min(strikeNumber, FINE_BY_STRIKE.length) - 1] ?? 3000;
}

/**
 * Applies a strike and everything that follows from it: the escalating fine,
 * the rating hit, and the ban on the third. Returns what happened so the caller
 * can tell the user.
 */
export function applyStrike(user, { reason, taskId, reportId }) {
  user.strikes = (user.strikes ?? 0) + 1;
  const fine = fineForStrike(user.strikes);
  user.finesOwed = (user.finesOwed ?? 0) + fine;
  user.rating = Math.max(1, Number(((user.rating ?? 5) - 0.7).toFixed(2)));

  user.strikeLog = user.strikeLog ?? [];
  user.strikeLog.push({ id: id("stk"), reason, taskId, reportId, fine, at: now() });

  const banned = user.strikes >= MAX_STRIKES;
  if (banned) {
    user.banned = true;
    user.bannedAt = now();
    user.banReason = `Reached ${MAX_STRIKES} strikes`;
  }
  save();
  return { strikes: user.strikes, fine, banned };
}

/**
 * A "too late" report is a lighter touch than fraud: it dents the rating and is
 * recorded, but only turns into a strike once it has happened three times.
 */
export function applyLateness(user, { taskId, reportId }) {
  user.latePenalties = (user.latePenalties ?? 0) + 1;
  user.rating = Math.max(1, Number(((user.rating ?? 5) - 0.25).toFixed(2)));
  save();

  if (user.latePenalties % 3 === 0) {
    return { ...applyStrike(user, { reason: "Repeatedly late", taskId, reportId }), escalated: true };
  }
  return { strikes: user.strikes ?? 0, escalated: false };
}

/* ------------------------------------------------------------------ */
/* Ratings                                                             */
/* ------------------------------------------------------------------ */

export function recomputeRating(userId) {
  const user = byId("users", userId);
  if (!user) return;
  const reviews = filter("reviews", (r) => r.revieweeId === userId);
  if (!reviews.length) return;
  const mean = reviews.reduce((sum, r) => sum + r.stars, 0) / reviews.length;
  // Penalties ride on top of the honest average so lateness still shows.
  const penalty = (user.latePenalties ?? 0) * 0.25 + (user.strikes ?? 0) * 0.7;
  user.rating = Number(Math.max(1, mean - penalty).toFixed(2));
  user.reviewCount = reviews.length;
  save();
}

/* ------------------------------------------------------------------ */
/* Making an account                                                   */
/* ------------------------------------------------------------------ */

/**
 * Every field a user record carries, in one place.
 *
 * There are three doors into this app now — phone + OTP from the mobile app,
 * email + OTP from the website, and Google — and an account made at one of them
 * has to be indistinguishable from an account made at another. When that shape
 * lived inline in the register route, the other two doors could only be built
 * by copying forty lines and hoping they stayed in step.
 *
 * `phone` and `passwordHash` are nullable by design: someone who arrived
 * through Google has proved an email and nothing else, and is not going to be
 * asked to invent a password to satisfy a column.
 */
export function createUser({
  phone = null,
  email,
  username,
  name = null,
  passwordHash = null,
  googleId = null,
  avatarUrl = null,
  isAdmin = false,
  emailVerified = false,
}) {
  return insert("users", {
    id: id("usr"),
    phone,
    username: String(username).trim(),
    name: String(name ?? username).trim(),
    email: String(email).trim().toLowerCase(),
    emailVerified,
    passwordHash,
    googleId,
    role: null,
    isAdmin,
    headline: null,
    bio: null,
    skills: [],
    interests: [],
    links: {},
    hourlyRate: null,
    availability: "available",
    avatarUrl,
    location: null,
    shareLocation: false,
    verification: { status: "not_required", licences: [] },
    rating: 5,
    reviewCount: 0,
    completedTasks: 0,
    strikes: 0,
    strikeLog: [],
    latePenalties: 0,
    finesOwed: 0,
    walletBalance: 0,
    banned: false,
    sessions: [],
    createdAt: now(),
    lastLoginAt: now(),
  });
}

/**
 * Turns whatever someone arrived with into a username nobody else holds.
 *
 * Google hands us "yogesh.kannah@gmail.com" and no username at all, so the
 * local part is the only sensible seed — but two people at different domains
 * can share one, and the first of them already took it. Rather than failing a
 * sign-in over a name the person never chose, we count up. They can change it
 * in Settings afterwards.
 */
export function uniqueUsername(seed) {
  const base =
    String(seed ?? "")
      .split("@")[0]
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "")
      .replace(/^[._-]+|[._-]+$/g, "")
      .slice(0, 20) || "user";

  const taken = (candidate) => db.users.some((u) => u.username.toLowerCase() === candidate);

  if (!taken(base) && base.length >= 3) return base;

  const padded = base.length >= 3 ? base : `${base}user`.slice(0, 20);
  for (let n = 1; n < 10_000; n += 1) {
    const candidate = `${padded}${n}`;
    if (!taken(candidate)) return candidate;
  }
  // 10,000 collisions on one name is not a real scenario, but a sign-in that
  // returns nothing at all would be worse than an ugly name.
  return `${padded}${Date.now().toString(36)}`;
}

/* ------------------------------------------------------------------ */
/* Projections — what each audience is allowed to see                  */
/* ------------------------------------------------------------------ */

/** The full record, for the owner of the account and for the admin. */
export function privateUser(user) {
  if (!user) return null;
  /**
   * `sessions` goes the same way as the password hash.
   *
   * It is the list of live bearer tokens for every device this person is
   * signed in on. The browser already holds the one it needs, so sending the
   * rest buys nothing and costs plenty: anything that can read one response —
   * an XSS, a logged body, a shared screenshot of devtools — would walk away
   * with tokens that survive a password change on every other device.
   */
  const { passwordHash, sessions, ...rest } = user;
  return { ...rest, initials: initialsOf(user.name || user.username) };
}

/**
 * What everyone else sees. Aadhaar is masked, the exact GPS fix is replaced by
 * the 3 km-rule blur, and the password never existed as far as this object is
 * concerned.
 */
export function publicUser(user, viewer = null) {
  if (!user) return null;
  const km = viewer?.location && user.location ? distanceKm(viewer.location, user.location) : null;
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    initials: initialsOf(user.name || user.username),
    avatarUrl: user.avatarUrl ?? null,
    role: user.role,
    headline: user.headline ?? null,
    bio: user.bio ?? null,
    skills: user.skills ?? [],
    interests: user.interests ?? [],
    qualification: user.verification?.qualification ?? null,
    aadhaarMasked: maskAadhaar(user.verification?.aadhaar),
    verified: user.verification?.status === "approved",
    verificationStatus: user.verification?.status ?? "not_required",
    licences: (user.verification?.licences ?? []).map((l) => ({
      id: l.id,
      title: l.title,
      fileUrl: l.fileUrl,
      verified: !!l.verified,
    })),
    links: user.links ?? {},
    rating: user.rating ?? 5,
    reviewCount: user.reviewCount ?? 0,
    completedTasks: user.completedTasks ?? 0,
    strikes: user.strikes ?? 0,
    banned: !!user.banned,
    hourlyRate: user.hourlyRate ?? null,
    availability: user.availability ?? "available",
    // Never the raw fix — always the blurred one.
    location: user.shareLocation ? fuzzLocation(user.location, user.id) : null,
    distanceKm: km == null ? null : Number(km.toFixed(2)),
    distanceLabel: describeDistance(km),
    createdAt: user.createdAt,
  };
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export function notify(userId, { type, title, body, taskId = null, conversationId = null }) {
  return insert("notifications", {
    id: id("ntf"),
    userId,
    type,
    title,
    body,
    taskId,
    conversationId,
    read: false,
    createdAt: now(),
  });
}

/* ------------------------------------------------------------------ */
/* Wallet — simulated in-app escrow                                    */
/* ------------------------------------------------------------------ */

/**
 * No real money moves anywhere: this is an in-app ledger so the escrow flow in
 * the blueprint (poster funds → work approved → acceptor paid) can be
 * demonstrated end to end without a payment gateway.
 */
export function ledger(userId, { type, amount, taskId = null, note = "" }) {
  const user = byId("users", userId);
  if (!user) return null;
  user.walletBalance = Number(((user.walletBalance ?? 0) + amount).toFixed(2));
  const entry = insert("transactions", {
    id: id("txn"),
    userId,
    type,
    amount,
    balanceAfter: user.walletBalance,
    taskId,
    note,
    createdAt: now(),
  });
  save();
  return entry;
}

/* ------------------------------------------------------------------ */
/* Task projection                                                     */
/* ------------------------------------------------------------------ */

export function publicTask(task, viewer = null) {
  if (!task) return null;
  const poster = byId("users", task.posterId);
  const acceptor = task.acceptorId ? byId("users", task.acceptorId) : null;
  const km = viewer?.location && task.location ? distanceKm(viewer.location, task.location) : null;
  const applications = filter("applications", (a) => a.taskId === task.id);

  return {
    ...task,
    location: fuzzLocation(task.location, task.id),
    exactLocationLabel: task.location?.label ?? null,
    distanceKm: km == null ? null : Number(km.toFixed(2)),
    distanceLabel: describeDistance(km),
    poster: publicUser(poster, viewer),
    acceptor: publicUser(acceptor, viewer),
    applicationCount: applications.length,
    // Only the poster gets to see who applied before they pick someone.
    applications:
      viewer && viewer.id === task.posterId
        ? applications.map((a) => ({ ...a, user: publicUser(byId("users", a.userId), viewer) }))
        : undefined,
    viewerHasApplied: viewer ? applications.some((a) => a.userId === viewer.id) : false,
    isOwner: viewer ? viewer.id === task.posterId : false,
    isAcceptor: viewer ? viewer.id === task.acceptorId : false,
  };
}
