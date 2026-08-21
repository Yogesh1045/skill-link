import { Router } from "express";
import { db, byId, insert, save } from "../store.js";
import {
  normalisePhone, isValidPhone, userByPhone, issueOtp, verifyOtp, phoneForChallenge,
  hashPassword, checkPassword, createSession, destroySession,
  requireAuth, shouldBeAdmin,
} from "../auth.js";
import { id, now, token, maskEmail, maskPhone } from "../util.js";
import { privateUser, ROLES, notify } from "../model.js";
import { upload, describeFile } from "../uploads.js";
import { toUser, toEveryone } from "../realtime.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Step 1 — prove you hold the phone number                            */
/* ------------------------------------------------------------------ */

/**
 * Two ways in, one identity. A phone number can be brand new — that is how you
 * sign up. An email address only works once it is on an existing account, so
 * the "one number, one account" rule still decides who exists.
 */
router.post("/request-otp", async (req, res) => {
  const rawEmail = String(req.body?.email ?? "").trim().toLowerCase();
  const byEmail = !req.body?.phone && !!rawEmail;

  let phone;
  let existing;

  if (byEmail) {
    existing = db.users.find((u) => u.email === rawEmail);
    // Saying "no account" is a small disclosure, but the alternative is a screen
    // that waits forever for a code nobody sent.
    if (!existing)
      return res.status(404).json({ error: "No account uses that email. Sign in with your mobile number." });
    phone = existing.phone;
  } else {
    phone = normalisePhone(req.body?.phone);
    if (!isValidPhone(phone))
      return res.status(400).json({ error: "Enter a valid 10-digit Indian mobile number." });
    existing = userByPhone(phone);
  }

  if (existing?.banned)
    return res.status(403).json({ error: `This account is banned: ${existing.banReason}`, banned: true });

  // Only ever the address already on the account — see issueOtp for why.
  const result = await issueOtp(phone, existing ? "login" : "signup", { email: existing?.email });
  if (result.error) return res.status(429).json(result);

  const sentBySms = result.delivery.sms.delivered === true;
  const sentByEmail = result.delivery.email.delivered === true;
  const delivered = sentBySms || sentByEmail;

  const sentTo = [
    sentBySms && `+91 ${phone}`,
    sentByEmail && maskEmail(existing.email),
  ].filter(Boolean);

  /**
   * Why the code is on screen instead of on a phone.
   *
   * "No provider configured" used to be the answer to every failure, which sent
   * whoever set this up hunting for a key they had already pasted in — the real
   * causes are usually a blocked SMTP port, an empty wallet or an unregistered
   * DLT template. A channel that tried and failed says so, and names itself.
   */
  const refused = [result.delivery.sms, result.delivery.email]
    .filter((channel) => channel.error && channel.provider && channel.provider !== "none")
    .map((channel) => channel.provider);

  const fallbackReason = refused.length
    ? `Shown here — ${[...new Set(refused)].join(" and ")} could not deliver it. The reason is in the server terminal.`
    : "Shown here and in the server terminal — no SMS or email provider configured.";

  res.json({
    // Someone who typed the number already knows it. Someone who typed an email
    // has not proved they know the number behind it, so they get an opaque
    // handle and a masked hint instead.
    phone: byEmail ? undefined : phone,
    phoneMasked: maskPhone(phone),
    challenge: result.otp.id,
    registered: !!existing,
    expiresAt: result.otp.expiresAt,
    sentBySms,
    sentByEmail,
    emailMasked: existing ? maskEmail(existing.email) : null,
    // Once a real gateway is carrying the code, it must stop coming back over
    // the wire — otherwise anyone who can call this endpoint owns every number.
    devCode: delivered ? undefined : result.otp.code,
    delivery: delivered ? `Sent to ${sentTo.join(" and ")}.` : fallbackReason,
  });
});

router.post("/verify-otp", (req, res) => {
  // `challenge` is what the email path hands back; a bare phone number still
  // works, which is what the Expo app and any older client send.
  const phone = req.body?.challenge
    ? phoneForChallenge(req.body.challenge)
    : normalisePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: "Request a code first." });

  const result = verifyOtp(phone, req.body?.code);
  if (result.error) return res.status(400).json(result);

  const user = userByPhone(phone);
  if (user) {
    const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
    user.lastLoginAt = now();
    save();
    return res.json({ registered: true, token: sessionToken, user: privateUser(user) });
  }

  // New number: hand back a one-shot ticket that unlocks registration. Without
  // it you cannot create an account, so an unverified number never gets in.
  const ticket = token();
  insert("otps", {
    id: id("tkt"),
    phone,
    code: "-",
    purpose: "signup-ticket",
    signupTicket: ticket,
    consumed: false,
    attempts: 0,
    createdAt: now(),
    expiresAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
  });

  res.json({ registered: false, signupTicket: ticket, phone });
});

/* ------------------------------------------------------------------ */
/* Step 2 — create the account                                         */
/* ------------------------------------------------------------------ */

router.post("/register", (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const { signupTicket, username, email, password, name } = req.body ?? {};

  const ticket = db.otps.find(
    (o) => o.phone === phone && o.signupTicket && o.signupTicket === signupTicket && !o.consumed,
  );
  if (!ticket) return res.status(400).json({ error: "Verify your phone number again." });
  if (new Date(ticket.expiresAt) < new Date())
    return res.status(400).json({ error: "That verification expired. Start again." });

  if (userByPhone(phone))
    return res.status(409).json({ error: "An account already exists for this number." });
  if (!username || String(username).trim().length < 3)
    return res.status(400).json({ error: "Username needs at least 3 characters." });
  if (!/^\S+@\S+\.\S+$/.test(email ?? ""))
    return res.status(400).json({ error: "Enter a valid email address." });
  if (!password || String(password).length < 6)
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  if (db.users.some((u) => u.username.toLowerCase() === String(username).trim().toLowerCase()))
    return res.status(409).json({ error: "That username is taken." });
  if (db.users.some((u) => u.email.toLowerCase() === String(email).trim().toLowerCase()))
    return res.status(409).json({ error: "That email is already registered." });

  const isAdmin = shouldBeAdmin(phone);

  const user = insert("users", {
    id: id("usr"),
    phone,
    username: String(username).trim(),
    name: String(name ?? username).trim(),
    email: String(email).trim().toLowerCase(),
    passwordHash: hashPassword(String(password)),
    role: null,
    isAdmin,
    headline: null,
    bio: null,
    skills: [],
    interests: [],
    links: {},
    hourlyRate: null,
    availability: "available",
    avatarUrl: null,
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

  ticket.consumed = true;
  save();

  const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
  if (isAdmin) console.log(`[auth] ${user.username} (+91 ${phone}) is the platform admin.`);

  res.status(201).json({ token: sessionToken, user: privateUser(user) });
});

/* ------------------------------------------------------------------ */
/* Password sign-in, for people already through the OTP gate once      */
/* ------------------------------------------------------------------ */

router.post("/login", (req, res) => {
  const { identifier, password } = req.body ?? {};
  const key = String(identifier ?? "").trim().toLowerCase();
  const user = db.users.find(
    (u) => u.email === key || u.username.toLowerCase() === key || u.phone === normalisePhone(key),
  );
  if (!user || !checkPassword(String(password ?? ""), user.passwordHash))
    return res.status(401).json({ error: "Wrong credentials." });
  if (user.banned)
    return res.status(403).json({ error: `Account banned: ${user.banReason}`, banned: true });

  const sessionToken = createSession(user, req.get("user-agent"));
  user.lastLoginAt = now();
  save();
  res.json({ token: sessionToken, user: privateUser(user) });
});

/* ------------------------------------------------------------------ */
/* Account switch — the website has no sign-in of its own              */
/* ------------------------------------------------------------------ */

/**
 * The web app has no login page, so it lists who exists and picks one. Both
 * routes are deliberately unauthenticated: there is no credential left on that
 * surface to authenticate with.
 *
 * The trade is explicit — anyone who can reach this server can become any
 * account, the admin included. That is the point on a LAN-only laptop
 * marketplace, and it is why the OTP routes above are left untouched: the phone
 * app still proves who it is before it gets a session.
 */
router.get("/accounts", (_req, res) => {
  const accounts = db.users.map((u) => ({
    id: u.id,
    username: u.username,
    name: u.name,
    avatarUrl: u.avatarUrl ?? null,
    role: u.role ?? null,
    isAdmin: !!u.isAdmin,
    banned: !!u.banned,
  }));
  res.json({ accounts });
});

/** Mints a session for whichever account was picked. No proof asked for. */
router.post("/session", (req, res) => {
  const user = byId("users", String(req.body?.userId ?? ""));
  if (!user) return res.status(404).json({ error: "No such account." });

  const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
  user.lastLoginAt = now();
  save();
  res.json({ token: sessionToken, user: privateUser(user) });
});

router.post("/logout", requireAuth, (req, res) => {
  destroySession(req.user, req.bearer);
  res.json({ ok: true });
});

router.get("/me", requireAuth, (req, res) => res.json({ user: privateUser(req.user) }));

/* ------------------------------------------------------------------ */
/* Step 3 — what are you here to do?                                   */
/* ------------------------------------------------------------------ */

router.post("/role", requireAuth, (req, res) => {
  const role = String(req.body?.role ?? "");
  if (!ROLES.includes(role)) return res.status(400).json({ error: "Pick a valid role." });

  req.user.role = role;
  // Posting only? Straight to the dashboard. Anything that involves accepting
  // work has to clear the admin first.
  if (role === "poster") {
    req.user.verification = { ...req.user.verification, status: "not_required" };
  } else if (req.user.verification?.status !== "approved") {
    req.user.verification = { ...req.user.verification, status: "details_required", licences: req.user.verification?.licences ?? [] };
  }
  save();
  res.json({ user: privateUser(req.user) });
});

/* ------------------------------------------------------------------ */
/* Step 4 — acceptor details, then wait for the admin                  */
/* ------------------------------------------------------------------ */

router.post("/verification", requireAuth, upload.array("licences", 6), (req, res) => {
  const body = req.body ?? {};
  const parseList = (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string") return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch { /* fall through to comma-splitting */ }
    return value.split(",").map((s) => s.trim()).filter(Boolean);
  };

  const fullName = String(body.fullName ?? "").trim();
  const qualification = String(body.qualification ?? "").trim();
  const aadhaar = String(body.aadhaar ?? "").replace(/\s/g, "");
  const skills = parseList(body.skills);
  const interests = parseList(body.interests);

  if (fullName.length < 3) return res.status(400).json({ error: "Enter your full name as on your ID." });
  if (!qualification) return res.status(400).json({ error: "Enter your qualification." });
  if (!/^\d{12}$/.test(aadhaar)) return res.status(400).json({ error: "Aadhaar must be 12 digits." });
  if (!skills.length) return res.status(400).json({ error: "Add at least one skill." });

  const licences = (req.files ?? []).map((file, index) => ({
    id: id("lic"),
    title: parseList(body.licenceTitles)[index] ?? file.originalname,
    ...describeFile(file),
    fileUrl: describeFile(file).url,
    verified: false,
    uploadedAt: now(),
  }));

  req.user.name = fullName;
  req.user.skills = skills;
  req.user.interests = interests;
  req.user.headline = String(body.headline ?? req.user.headline ?? "").trim() || null;
  req.user.bio = String(body.bio ?? req.user.bio ?? "").trim() || null;
  req.user.hourlyRate = body.hourlyRate ? Number(body.hourlyRate) : req.user.hourlyRate;
  req.user.links = {
    linkedin: String(body.linkedin ?? "").trim() || null,
    instagram: String(body.instagram ?? "").trim() || null,
    facebook: String(body.facebook ?? "").trim() || null,
    website: String(body.website ?? "").trim() || null,
  };
  req.user.verification = {
    status: "pending",
    fullName,
    qualification,
    aadhaar,
    experience: String(body.experience ?? "").trim(),
    licences: [...(req.user.verification?.licences ?? []), ...licences],
    submittedAt: now(),
    reviewedAt: null,
    reviewedBy: null,
    adminNote: null,
  };
  save();

  // Every admin gets pinged the moment something lands in their queue.
  for (const admin of db.users.filter((u) => u.isAdmin)) {
    notify(admin.id, {
      type: "verification_submitted",
      title: "New acceptor awaiting approval",
      body: `${fullName} submitted their details for verification.`,
    });
    toUser(admin.id, "verification:submitted", { user: privateUser(req.user) });
  }

  res.json({ user: privateUser(req.user) });
});

/* ------------------------------------------------------------------ */
/* Location — the switch behind the 3 km rule                          */
/* ------------------------------------------------------------------ */

router.post("/location", requireAuth, (req, res) => {
  const { lat, lng, label, share } = req.body ?? {};
  if (share === false) {
    req.user.shareLocation = false;
    save();
    return res.json({ user: privateUser(req.user) });
  }
  if (typeof lat !== "number" || typeof lng !== "number")
    return res.status(400).json({ error: "Location needs numeric lat and lng." });

  req.user.location = { lat, lng, label: label ?? req.user.location?.label ?? null, updatedAt: now() };
  req.user.shareLocation = true;
  save();
  toEveryone("presence:moved", { userId: req.user.id });
  res.json({ user: privateUser(req.user) });
});

export default router;
