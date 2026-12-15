import { Router } from "express";
import { db, byId, insert, save } from "../store.js";
import {
  normalisePhone, isValidPhone, userByPhone, userByEmail, userForSubject,
  issueOtp, verifyOtp, subjectForChallenge,
  hashPassword, checkPassword, createSession, destroySession,
  requireAuth, shouldBeAdmin,
} from "../auth.js";
import { id, now, token, maskEmail, maskPhone } from "../util.js";
import { privateUser, ROLES, notify, createUser, uniqueUsername } from "../model.js";
import { verifyGoogleIdToken, googleEnabled, googleClientId } from "../google.js";
import { signInLimiter, signUpLimiter, otpLimiter } from "../security.js";
import { upload, describeFile } from "../uploads.js";
import { toUser, toEveryone } from "../realtime.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Step 1 — prove you hold the phone number, or the inbox              */
/* ------------------------------------------------------------------ */

/**
 * Two ways in, two identities.
 *
 * A phone number can be brand new — that is how the mobile app signs people up.
 * An email address can now be brand new too, which is how the website does it:
 * the code goes to the address that was typed, and holding the code is what
 * proves the address belongs to whoever typed it.
 *
 * The rule that replaced "one number, one account" is simply that you cannot
 * get in without demonstrating control of whichever identity you named.
 */
router.post("/request-otp", otpLimiter, async (req, res) => {
  const rawEmail = String(req.body?.email ?? "").trim().toLowerCase();
  const byEmail = !req.body?.phone && !!rawEmail;

  let subject;
  let existing;

  if (byEmail) {
    if (!/^\S+@\S+\.\S+$/.test(rawEmail))
      return res.status(400).json({ error: "Enter a valid email address." });

    existing = userByEmail(rawEmail);
    /**
     * An address already on an account gets its code the old way — keyed to
     * that account's phone number, so the same code works whichever way the
     * person later comes back. A brand new address is its own identity.
     */
    subject = existing?.phone ? { phone: existing.phone } : { email: rawEmail };
  } else {
    const phone = normalisePhone(req.body?.phone);
    if (!isValidPhone(phone))
      return res.status(400).json({ error: "Enter a valid 10-digit Indian mobile number." });
    existing = userByPhone(phone);
    subject = { phone };
  }

  if (existing?.banned)
    return res.status(403).json({ error: `This account is banned: ${existing.banReason}`, banned: true });

  /**
   * Where the code is mailed. For an existing account that is the address on
   * the account and never the one that was typed — see issueOtp for why. For a
   * new address it is the address itself, which is the thing being proved.
   */
  const deliverTo = existing ? existing.email : rawEmail || null;

  const result = await issueOtp(subject, existing ? "login" : "signup", { deliverTo });
  if (result.error) return res.status(429).json(result);

  const sentBySms = result.delivery.sms.delivered === true;
  const sentByEmail = result.delivery.email.delivered === true;
  const delivered = sentBySms || sentByEmail;

  const sentTo = [
    sentBySms && `+91 ${subject.phone}`,
    sentByEmail && maskEmail(deliverTo),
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
    phone: byEmail ? undefined : subject.phone,
    phoneMasked: maskPhone(subject.phone),
    challenge: result.otp.id,
    registered: !!existing,
    expiresAt: result.otp.expiresAt,
    sentBySms,
    sentByEmail,
    emailMasked: maskEmail(deliverTo),
    // Once a real gateway is carrying the code, it must stop coming back over
    // the wire — otherwise anyone who can call this endpoint owns every number.
    devCode: delivered ? undefined : result.otp.code,
    delivery: delivered ? `Sent to ${sentTo.join(" and ")}.` : fallbackReason,
  });
});

router.post("/verify-otp", signInLimiter, (req, res) => {
  // `challenge` is what the email path hands back; a bare phone number still
  // works, which is what the Expo app and any older client send.
  const subject = req.body?.challenge
    ? subjectForChallenge(req.body.challenge)
    : { phone: normalisePhone(req.body?.phone) };
  if (!subject || (!subject.phone && !subject.email))
    return res.status(400).json({ error: "Request a code first." });

  const result = verifyOtp(subject, req.body?.code);
  if (result.error) return res.status(400).json(result);

  const user = userForSubject(subject);
  if (user) {
    // Coming in through an address proves the address, which the account may
    // never have had proved before.
    if (subject.email) user.emailVerified = true;
    const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
    user.lastLoginAt = now();
    save();
    return res.json({ registered: true, token: sessionToken, user: privateUser(user) });
  }

  // New identity: hand back a one-shot ticket that unlocks registration. Without
  // it you cannot create an account, so nothing unverified ever gets in.
  const ticket = token();
  insert("otps", {
    id: id("tkt"),
    phone: subject.phone ?? null,
    email: subject.email ?? null,
    code: "-",
    purpose: "signup-ticket",
    signupTicket: ticket,
    consumed: false,
    attempts: 0,
    createdAt: now(),
    expiresAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
  });

  res.json({
    registered: false,
    signupTicket: ticket,
    phone: subject.phone ?? undefined,
    email: subject.email ?? undefined,
  });
});

/* ------------------------------------------------------------------ */
/* Step 2 — create the account                                         */
/* ------------------------------------------------------------------ */

router.post("/register", (req, res) => {
  const phone = normalisePhone(req.body?.phone) || null;
  const { signupTicket, username, email, password, name } = req.body ?? {};
  const rawEmail = String(email ?? "").trim().toLowerCase();

  /**
   * The ticket decides what has actually been proved. A phone ticket means the
   * number is verified and the address is just a field on the form; an email
   * ticket means the reverse, and there may be no number at all.
   */
  const ticket = db.otps.find(
    (o) =>
      o.signupTicket &&
      o.signupTicket === signupTicket &&
      !o.consumed &&
      (o.phone ? o.phone === phone : o.email === rawEmail),
  );
  if (!ticket) return res.status(400).json({ error: "Verify your details again." });
  if (new Date(ticket.expiresAt) < new Date())
    return res.status(400).json({ error: "That verification expired. Start again." });

  const viaEmail = !ticket.phone;

  if (phone && userByPhone(phone))
    return res.status(409).json({ error: "An account already exists for this number." });

  /**
   * The phone app asks for a username on its signup form. The website never
   * does — someone who verified their inbox has already told us everything we
   * need, and stopping them on a "pick a handle" screen to satisfy a column
   * would be the app's own bookkeeping leaking into their way in. So the
   * address supplies one, and Settings is where it gets changed.
   */
  const chosenUsername = String(username ?? "").trim() || (viaEmail ? uniqueUsername(rawEmail) : "");
  if (chosenUsername.length < 3)
    return res.status(400).json({ error: "Username needs at least 3 characters." });
  if (!/^\S+@\S+\.\S+$/.test(rawEmail))
    return res.status(400).json({ error: "Enter a valid email address." });
  /**
   * Someone who arrived through their inbox has already proved who they are, so
   * a password is optional for them — but if they set one anyway it still has
   * to be worth having.
   */
  if (!viaEmail && !password)
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  if (password && String(password).length < 6)
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  if (db.users.some((u) => u.username.toLowerCase() === chosenUsername.toLowerCase()))
    return res.status(409).json({ error: "That username is taken." });
  if (userByEmail(rawEmail))
    return res.status(409).json({ error: "That email is already registered." });

  const isAdmin = shouldBeAdmin(phone);

  const user = createUser({
    phone,
    username: chosenUsername,
    name: name ?? chosenUsername,
    email: rawEmail,
    passwordHash: password ? hashPassword(String(password)) : null,
    isAdmin,
    emailVerified: viaEmail,
  });

  ticket.consumed = true;
  save();

  const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
  if (isAdmin)
    console.log(`[auth] ${user.username} (${phone ? `+91 ${phone}` : rawEmail}) is the platform admin.`);

  res.status(201).json({ token: sessionToken, user: privateUser(user) });
});

/* ------------------------------------------------------------------ */
/* Password sign-in, for people already through the OTP gate once      */
/* ------------------------------------------------------------------ */

router.post("/login", signInLimiter, (req, res) => {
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
/* Signing up with a password                                          */
/* ------------------------------------------------------------------ */

/**
 * Creating an account from the website, with nothing to prove first.
 *
 * This is the deliberate counterpart to /register, which will not make an
 * account until an OTP ticket says the phone or the inbox was verified. Here
 * the username and the password ARE the account: whoever picks them owns it.
 *
 * The trade is explicit and worth naming. Nothing checks that the email address
 * typed below belongs to the person typing it, so an address collected here is
 * a contact detail and not proof of identity — `emailVerified` stays false, and
 * nothing downstream should treat it as trusted until something verifies it.
 * The OTP and Google doors both still set it true, so the flag stays meaningful.
 */
router.post("/signup", signUpLimiter, (req, res) => {
  const { username, email, password, confirmPassword, name } = req.body ?? {};

  const handle = String(username ?? "").trim();
  const rawEmail = String(email ?? "").trim().toLowerCase();
  const secret = String(password ?? "");

  if (handle.length < 3)
    return res.status(400).json({ error: "Username needs at least 3 characters." });
  if (!/^[a-zA-Z0-9._-]+$/.test(handle))
    return res.status(400).json({ error: "Usernames can use letters, numbers, dots, dashes and underscores." });
  if (!/^\S+@\S+\.\S+$/.test(rawEmail))
    return res.status(400).json({ error: "Enter a valid email address." });
  if (secret.length < 6)
    return res.status(400).json({ error: "Password must be at least 6 characters." });

  /**
   * The confirm field is really the browser's job, but it is checked here too:
   * the server is the only part of this that a hand-written request cannot skip,
   * and a mistyped password nobody caught is an account its owner cannot open.
   */
  if (confirmPassword !== undefined && String(confirmPassword) !== secret)
    return res.status(400).json({ error: "Those two passwords don't match." });

  if (db.users.some((u) => u.username.toLowerCase() === handle.toLowerCase()))
    return res.status(409).json({ error: "That username is taken." });
  if (userByEmail(rawEmail))
    return res.status(409).json({ error: "That email is already registered." });

  // No phone number was collected, so the "first account on an empty database
  // owns the platform" rule is asked without one.
  const isAdmin = shouldBeAdmin(null);

  const user = createUser({
    username: handle,
    name: name ?? handle,
    email: rawEmail,
    passwordHash: hashPassword(secret),
    isAdmin,
    emailVerified: false,
  });

  save();

  const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
  if (isAdmin) console.log(`[auth] ${user.username} (${rawEmail}) is the platform admin.`);

  res.status(201).json({ token: sessionToken, user: privateUser(user) });
});

/* ------------------------------------------------------------------ */
/* Sign in with Google                                                 */
/* ------------------------------------------------------------------ */

/**
 * What the sign-in screen is allowed to offer.
 *
 * The client cannot know whether Google is configured — the client id lives in
 * server/.env — and a "Sign in with Google" button that cannot work is worse
 * than no button. So the screen asks first and renders accordingly.
 *
 * The client id is not a secret; it ships to every browser that loads Google's
 * script. The client *secret* is not used by this flow and is not here.
 */
router.get("/providers", (_req, res) => {
  res.json({
    google: { enabled: googleEnabled(), clientId: googleClientId() || null },
  });
});

/**
 * Exchanges a Google ID token for a session on this server.
 *
 * The browser has already done the Google dance and comes back holding a signed
 * assertion of exactly one fact: this person controls this email address.
 * google.js decides whether to believe it. Everything here is what we do once
 * we do.
 */
router.post("/google", async (req, res) => {
  if (!googleEnabled())
    return res.status(501).json({ error: "Google sign-in is not set up on this server." });

  let identity;
  try {
    identity = await verifyGoogleIdToken(req.body?.credential);
  } catch (err) {
    return res.status(401).json({ error: err.message });
  }

  /**
   * Match on the Google account id first — it survives someone changing the
   * address on their Google account — and fall back to the email for accounts
   * that existed before Google sign-in did.
   */
  let user =
    db.users.find((u) => u.googleId && u.googleId === identity.googleId) ??
    db.users.find((u) => (u.email ?? "").toLowerCase() === identity.email);

  const created = !user;

  if (!user) {
    user = createUser({
      email: identity.email,
      username: uniqueUsername(identity.email),
      name: identity.name ?? identity.email.split("@")[0],
      googleId: identity.googleId,
      avatarUrl: identity.picture,
      // A Google account carries no phone number, so the "first account on a
      // fresh database owns the platform" rule is asked without one.
      isAdmin: shouldBeAdmin(null),
      emailVerified: true,
    });
  }

  if (user.banned)
    return res.status(403).json({ error: `This account is banned: ${user.banReason}`, banned: true });

  // Bind Google to whatever we matched, so the next sign-in takes the stable
  // path above even if the address later changes.
  user.googleId ??= identity.googleId;
  user.emailVerified = true;
  user.avatarUrl ??= identity.picture;
  if (!user.name && identity.name) user.name = identity.name;

  const sessionToken = createSession(user, req.body?.device ?? req.get("user-agent"));
  user.lastLoginAt = now();
  save();

  if (created) console.log(`[auth] ${user.username} signed up with Google (${identity.email}).`);

  res.status(created ? 201 : 200).json({ token: sessionToken, user: privateUser(user), created });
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
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng))
    return res.status(400).json({ error: "Location needs numeric lat and lng." });

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180)
    return res.status(400).json({ error: "That location is off the map." });

  /**
   * Null Island.
   *
   * A reading of exactly 0,0 is a point in the Atlantic that nobody has ever
   * posted a task from. It is what a failed GPS read looks like when something
   * upstream defaults a missing number to zero, and saving it is worse than
   * refusing it: the account silently lands thousands of kilometres from every
   * task and the feed stays empty forever, with nothing on screen to explain
   * why. Better to reject it and let the app ask again.
   */
  if (lat === 0 && lng === 0)
    return res.status(400).json({ error: "That location didn't come through. Try sharing it again." });

  req.user.location = { lat, lng, label: label ?? req.user.location?.label ?? null, updatedAt: now() };
  req.user.shareLocation = true;
  save();
  toEveryone("presence:moved", { userId: req.user.id });
  res.json({ user: privateUser(req.user) });
});

export default router;
