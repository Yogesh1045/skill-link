import { Router } from "express";
import { db, byId, filter, insert, save } from "../store.js";
import { requireAuth } from "../auth.js";
import { id, now, distanceKm, RADIUS_KM, clamp } from "../util.js";
import { privateUser, publicUser, canAcceptTasks, ledger, notify } from "../model.js";
import { upload, fileUrl, describeFile } from "../uploads.js";
import { toUser } from "../realtime.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Your own account                                                    */
/* ------------------------------------------------------------------ */

router.patch("/me", requireAuth, (req, res) => {
  const b = req.body ?? {};
  const editable = ["name", "headline", "bio", "hourlyRate", "availability"];
  for (const key of editable) if (key in b) req.user[key] = b[key];
  if (Array.isArray(b.skills)) req.user.skills = b.skills.slice(0, 20);
  if (Array.isArray(b.interests)) req.user.interests = b.interests.slice(0, 20);
  if (b.links && typeof b.links === "object") req.user.links = { ...req.user.links, ...b.links };
  if (typeof b.shareLocation === "boolean") req.user.shareLocation = b.shareLocation;
  if (b.preferences && typeof b.preferences === "object")
    req.user.preferences = { ...(req.user.preferences ?? {}), ...b.preferences };
  save();
  res.json({ user: privateUser(req.user) });
});

router.post("/me/avatar", requireAuth, upload.single("avatar"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Pick an image." });
  req.user.avatarUrl = fileUrl(req.file);
  save();
  res.json({ user: privateUser(req.user) });
});

/** Extra licences after the first submission — e.g. a new certificate. */
router.post("/me/licences", requireAuth, upload.array("licences", 6), (req, res) => {
  const titles = Array.isArray(req.body?.titles) ? req.body.titles : [req.body?.titles].filter(Boolean);
  const added = (req.files ?? []).map((file, index) => ({
    id: id("lic"),
    title: titles[index] ?? file.originalname,
    ...describeFile(file),
    fileUrl: fileUrl(file),
    verified: false,
    uploadedAt: now(),
  }));
  if (!added.length) return res.status(400).json({ error: "Attach at least one file." });

  req.user.verification = {
    ...(req.user.verification ?? { status: "details_required" }),
    licences: [...(req.user.verification?.licences ?? []), ...added],
  };
  save();
  res.json({ user: privateUser(req.user) });
});

/* ------------------------------------------------------------------ */
/* Wallet                                                              */
/* ------------------------------------------------------------------ */

router.get("/me/wallet", requireAuth, (req, res) => {
  res.json({
    balance: req.user.walletBalance ?? 0,
    finesOwed: req.user.finesOwed ?? 0,
    transactions: filter("transactions", (t) => t.userId === req.user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 60),
  });
});

/**
 * Simulated top-up. A real build swaps this for a gateway callback; the rest of
 * the escrow flow already behaves correctly against the ledger.
 */
router.post("/me/wallet/topup", requireAuth, (req, res) => {
  const amount = clamp(Number(req.body?.amount) || 0, 1, 200000);
  if (!amount) return res.status(400).json({ error: "Enter an amount." });
  ledger(req.user.id, { type: "topup", amount, note: "Wallet top-up (simulated)" });
  res.json({ balance: req.user.walletBalance });
});

router.post("/me/wallet/pay-fine", requireAuth, (req, res) => {
  const owed = req.user.finesOwed ?? 0;
  if (owed <= 0) return res.status(400).json({ error: "No fines outstanding." });
  if ((req.user.walletBalance ?? 0) < owed)
    return res.status(400).json({ error: "Not enough balance to clear the fine." });

  ledger(req.user.id, { type: "fine", amount: -owed, note: "Fine paid" });
  req.user.finesOwed = 0;
  save();
  res.json({ balance: req.user.walletBalance, finesOwed: 0 });
});

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

router.get("/me/notifications", requireAuth, (req, res) => {
  const notifications = filter("notifications", (n) => n.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 60);
  res.json({ notifications, unread: notifications.filter((n) => !n.read).length });
});

router.post("/me/notifications/read", requireAuth, (req, res) => {
  for (const n of filter("notifications", (n) => n.userId === req.user.id)) n.read = true;
  save();
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* People nearby                                                       */
/* ------------------------------------------------------------------ */

/** Approved acceptors inside the viewer's 3 km — the "Find Freelancers" page. */
router.get("/nearby", requireAuth, (req, res) => {
  const radius = clamp(Number(req.query.radius) || RADIUS_KM, 0.5, RADIUS_KM);
  if (!req.user.location) return res.json({ users: [], needsLocation: true, radius });

  const users = db.users
    .filter((u) => u.id !== req.user.id && !u.banned && canAcceptTasks(u) && u.shareLocation && u.location)
    .map((u) => ({ user: u, km: distanceKm(req.user.location, u.location) }))
    .filter(({ km }) => km <= radius)
    .sort((a, b) => a.km - b.km)
    .map(({ user }) => publicUser(user, req.user));

  res.json({ users, needsLocation: false, radius });
});

/* ------------------------------------------------------------------ */
/* Someone else's profile page                                         */
/* ------------------------------------------------------------------ */

/**
 * "he has to have a specialized page for himself that should have his past
 * tasks and review of the task he done" — this is that page's data.
 */
router.get("/:id", requireAuth, (req, res) => {
  const user = byId("users", req.params.id);
  if (!user) return res.status(404).json({ error: "Profile not found." });

  const completed = db.tasks
    .filter((t) => t.status === "completed" && (t.acceptorId === user.id || t.posterId === user.id))
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))
    .slice(0, 20)
    .map((t) => ({
      id: t.id,
      title: t.title,
      tag: t.tag,
      budget: t.budget,
      completedAt: t.completedAt,
      role: t.acceptorId === user.id ? "acceptor" : "poster",
    }));

  const reviews = filter("reviews", (r) => r.revieweeId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30);

  res.json({
    user: publicUser(user, req.user),
    pastTasks: completed,
    reviews,
    activeTaskCount: db.tasks.filter(
      (t) => t.acceptorId === user.id && ["assigned", "in_progress", "awaiting_payment"].includes(t.status),
    ).length,
  });
});

/* ------------------------------------------------------------------ */
/* Freelancer teams                                                    */
/* ------------------------------------------------------------------ */

/**
 * "a small team or a small company or even a big company could register in the
 * freelance page with a small amount so when a client wants to hire a team they
 * could see the whole team in this and can hire them."
 */
const LISTING_FEE = 499;

router.get("/teams/all", requireAuth, (req, res) => {
  const teams = db.teams
    .filter((t) => t.active)
    .map((t) => ({
      ...t,
      owner: publicUser(byId("users", t.ownerId), req.user),
      distanceKm:
        req.user.location && t.location
          ? Number(distanceKm(req.user.location, t.location).toFixed(2))
          : null,
    }))
    .sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  res.json({ teams, listingFee: LISTING_FEE });
});

router.post("/teams", requireAuth, upload.single("logo"), (req, res) => {
  const b = req.body ?? {};
  const name = String(b.name ?? "").trim();
  if (name.length < 2) return res.status(400).json({ error: "Give the team a name." });
  if ((req.user.walletBalance ?? 0) < LISTING_FEE)
    return res.status(400).json({
      error: `Listing a team costs ₹${LISTING_FEE}. Top up your wallet first.`,
      needsTopUp: true,
    });

  const parseList = (value) => {
    if (Array.isArray(value)) return value;
    if (!value) return [];
    try { const p = JSON.parse(value); if (Array.isArray(p)) return p; } catch { /* comma list */ }
    return String(value).split(",").map((s) => s.trim()).filter(Boolean);
  };

  ledger(req.user.id, { type: "listing_fee", amount: -LISTING_FEE, note: `Team listing: ${name}` });

  const team = insert("teams", {
    id: id("tem"),
    ownerId: req.user.id,
    name,
    kind: ["team", "company"].includes(b.kind) ? b.kind : "team",
    tagline: String(b.tagline ?? "").trim(),
    about: String(b.about ?? "").trim(),
    skills: parseList(b.skills),
    members: parseList(b.members).map((m) => (typeof m === "string" ? { name: m, role: "Member" } : m)),
    rate: b.rate ? Number(b.rate) : null,
    logoUrl: req.file ? fileUrl(req.file) : null,
    location: req.user.location ?? null,
    contactPhone: req.user.phone,
    rating: 5,
    hires: 0,
    active: true,
    createdAt: now(),
  });

  res.status(201).json({ team, wallet: req.user.walletBalance });
});

router.post("/teams/:id/hire", requireAuth, (req, res) => {
  const team = byId("teams", req.params.id);
  if (!team) return res.status(404).json({ error: "Team not found." });
  if (team.ownerId === req.user.id) return res.status(400).json({ error: "That's your own team." });

  team.hires = (team.hires ?? 0) + 1;
  save();

  // Hiring a team opens a thread with whoever runs it.
  const existing = db.conversations.find(
    (c) => c.participantIds.includes(req.user.id) && c.participantIds.includes(team.ownerId) && !c.taskId,
  );
  const conversation =
    existing ??
    insert("conversations", {
      id: id("cnv"),
      taskId: null,
      participantIds: [req.user.id, team.ownerId],
      lastMessage: `${req.user.name} wants to hire ${team.name}`,
      lastMessageAt: now(),
      unread: { [req.user.id]: 0, [team.ownerId]: 1 },
      createdAt: now(),
    });

  insert("messages", {
    id: id("msg"),
    conversationId: conversation.id,
    senderId: req.user.id,
    senderName: req.user.name,
    kind: "text",
    body: String(req.body?.message ?? `Hi — I'd like to hire ${team.name}.`).trim(),
    attachments: [],
    createdAt: now(),
  });
  save();

  notify(team.ownerId, {
    type: "hire_request",
    title: `${req.user.name} wants to hire ${team.name}`,
    body: "Open the conversation to reply.",
    conversationId: conversation.id,
  });
  toUser(team.ownerId, "conversation:new", { conversationId: conversation.id, taskId: null });

  res.json({ conversationId: conversation.id });
});

export default router;
