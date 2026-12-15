/**
 * The admin console's API — the platform owner's desk.
 *
 * Its main job is the one the blueprint calls out: nobody gets to accept tasks
 * until a human has looked at their qualification, Aadhaar and licences and
 * said yes. Strikes, bans and fraud reports land here too.
 */
import { Router } from "express";
import { db, byId, filter, save } from "../store.js";
import { requireAuth, requireAdmin } from "../auth.js";
import { now, maskAadhaar } from "../util.js";
import { publicUser, privateUser, applyStrike, notify, MAX_STRIKES } from "../model.js";
import { toUser } from "../realtime.js";
import { onlineCount } from "../realtime.js";
import { smsEnabled } from "../sms.js";

const router = Router();
/**
 * Whether the console asks who you are.
 *
 * Open by default: this is a LAN tool, meant to be reached by typing /admin on
 * the one laptop running the marketplace, and a sign-in screen in front of it
 * was friction with little behind it.
 *
 * Be clear-eyed about the trade. With this open, anyone who can reach this
 * server can ban accounts, grant themselves admin, approve verifications, and
 * read OTP codes and the last four digits of Aadhaar numbers — no credential
 * required. That is only acceptable while "anyone who can reach this server"
 * means "someone already on your Wi-Fi". Put this on a public address and set
 *
 *     SKILLLINK_ADMIN_AUTH=required
 *
 * in server/.env, which restores the old behaviour: a signed-in admin account.
 */
const adminAuthRequired = () =>
  (process.env.SKILLLINK_ADMIN_AUTH ?? "open").toLowerCase() === "required";

router.use((req, res, next) => {
  if (!adminAuthRequired()) return next();
  requireAuth(req, res, (err) => (err ? next(err) : requireAdmin(req, res, next)));
});

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

router.get("/overview", (_req, res) => {
  const tasks = db.tasks.filter((t) => !t.deletedAt);
  res.json({
    stats: {
      users: db.users.length,
      online: onlineCount(),
      pendingApprovals: db.users.filter((u) => u.verification?.status === "pending").length,
      approvedAcceptors: db.users.filter((u) => u.verification?.status === "approved").length,
      openTasks: tasks.filter((t) => t.status === "open").length,
      activeTasks: tasks.filter((t) => ["assigned", "in_progress", "awaiting_payment"].includes(t.status)).length,
      completedTasks: tasks.filter((t) => t.status === "completed").length,
      openReports: db.reports.filter((r) => r.status === "open").length,
      bannedUsers: db.users.filter((u) => u.banned).length,
      escrowHeld: tasks
        .filter((t) => t.escrow?.funded && !t.escrow?.releasedAt)
        .reduce((sum, t) => sum + t.escrow.amount, 0),
    },
  });
});

/* ------------------------------------------------------------------ */
/* Acceptor approvals — the core of this page                          */
/* ------------------------------------------------------------------ */

/** The full submission, Aadhaar unmasked, because verifying it is the job. */
const submission = (user) => ({
  id: user.id,
  username: user.username,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  avatarUrl: user.avatarUrl,
  skills: user.skills ?? [],
  interests: user.interests ?? [],
  links: user.links ?? {},
  headline: user.headline,
  bio: user.bio,
  hourlyRate: user.hourlyRate,
  rating: user.rating,
  strikes: user.strikes ?? 0,
  banned: !!user.banned,
  createdAt: user.createdAt,
  verification: {
    ...user.verification,
    aadhaarMasked: maskAadhaar(user.verification?.aadhaar),
  },
});

router.get("/verifications", (req, res) => {
  const wanted = req.query.status ?? "pending";
  const users = db.users
    .filter((u) => (wanted === "all" ? !!u.verification?.submittedAt : u.verification?.status === wanted))
    .sort((a, b) => (b.verification?.submittedAt ?? "").localeCompare(a.verification?.submittedAt ?? ""))
    .map(submission);
  res.json({ users, counts: {
    pending: db.users.filter((u) => u.verification?.status === "pending").length,
    approved: db.users.filter((u) => u.verification?.status === "approved").length,
    rejected: db.users.filter((u) => u.verification?.status === "rejected").length,
  } });
});

router.post("/verifications/:userId/:decision", (req, res) => {
  const { decision } = req.params;
  if (!["approve", "reject"].includes(decision))
    return res.status(400).json({ error: "Decision must be approve or reject." });

  const user = byId("users", req.params.userId);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (!user.verification?.submittedAt)
    return res.status(400).json({ error: "This user hasn't submitted anything yet." });

  const approved = decision === "approve";
  user.verification = {
    ...user.verification,
    status: approved ? "approved" : "rejected",
    reviewedAt: now(),
    reviewedBy: req.user?.username ?? "admin console",
    adminNote: String(req.body?.note ?? "").trim() || null,
  };
  if (approved) for (const licence of user.verification.licences ?? []) licence.verified = true;
  save();

  notify(user.id, {
    type: approved ? "verification_approved" : "verification_rejected",
    title: approved ? "You're approved" : "Verification needs changes",
    body: approved
      ? "Your details cleared review. You can start accepting tasks around you."
      : user.verification.adminNote || "Your submission was rejected. Update your details and resubmit.",
  });
  // The waiting screen on their phone and browser both move on immediately.
  toUser(user.id, "verification:decided", { status: user.verification.status, user: privateUser(user) });

  res.json({ user: submission(user) });
});

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

router.get("/users", (req, res) => {
  const q = String(req.query.q ?? "").toLowerCase();
  const users = db.users
    .filter((u) =>
      !q || [u.name, u.username, u.email, u.phone].some((v) => String(v ?? "").toLowerCase().includes(q)),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(submission);
  res.json({ users });
});

router.post("/users/:id/ban", (req, res) => {
  const user = byId("users", req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (user.isAdmin) return res.status(400).json({ error: "You can't ban an admin." });

  user.banned = true;
  user.bannedAt = now();
  user.banReason = String(req.body?.reason ?? "Banned by admin").trim();
  user.sessions = []; // kick them off every device at once
  save();
  toUser(user.id, "account:banned", { reason: user.banReason });
  res.json({ user: submission(user) });
});

router.post("/users/:id/unban", (req, res) => {
  const user = byId("users", req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  user.banned = false;
  user.banReason = null;
  user.strikes = 0;
  user.strikeLog = [];
  save();
  notify(user.id, { type: "unbanned", title: "Your account is active again", body: "Strikes cleared by the admin." });
  res.json({ user: submission(user) });
});

router.post("/users/:id/strike", (req, res) => {
  const user = byId("users", req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  const result = applyStrike(user, { reason: String(req.body?.reason ?? "Admin action"), taskId: req.body?.taskId ?? null });
  notify(user.id, {
    type: "strike",
    title: `Strike ${result.strikes} of ${MAX_STRIKES}`,
    body: `₹${result.fine} fine added.${result.banned ? " Your account is now banned." : ""}`,
  });
  toUser(user.id, "user:update", { userId: user.id });
  res.json({ user: submission(user), ...result });
});

router.post("/users/:id/admin", (req, res) => {
  const user = byId("users", req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  user.isAdmin = !!req.body?.isAdmin;
  save();
  res.json({ user: submission(user) });
});

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

router.get("/reports", (_req, res) => {
  const reports = db.reports
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => ({
      ...r,
      reporter: publicUser(byId("users", r.reporterId)),
      accused: publicUser(byId("users", r.accusedId)),
      task: byId("tasks", r.taskId) ? { id: r.taskId, title: byId("tasks", r.taskId).title } : null,
    }));
  res.json({ reports });
});

router.post("/reports/:id/resolve", (req, res) => {
  const report = byId("reports", req.params.id);
  if (!report) return res.status(404).json({ error: "Report not found." });

  const action = req.body?.action;
  if (!["strike", "dismiss"].includes(action))
    return res.status(400).json({ error: "Action must be strike or dismiss." });

  const accused = byId("users", report.accusedId);
  report.status = "resolved";
  report.resolvedAt = now();
  report.resolvedBy = req.user?.username ?? "admin console";

  if (action === "strike" && accused) {
    const result = applyStrike(accused, {
      reason: report.kind === "scam" ? "Scam / fraud" : "Repeatedly late",
      taskId: report.taskId,
      reportId: report.id,
    });
    report.outcome = `Strike ${result.strikes} applied, ₹${result.fine} fine.${result.banned ? " Account banned." : ""}`;
    notify(accused.id, {
      type: "strike",
      title: `Strike ${result.strikes} of ${MAX_STRIKES}`,
      body: report.outcome,
      taskId: report.taskId,
    });
    toUser(accused.id, "user:update", { userId: accused.id });
  } else {
    report.outcome = String(req.body?.note ?? "Dismissed after review.");
  }
  save();

  notify(report.reporterId, {
    type: "report_resolved",
    title: "Your report was reviewed",
    body: report.outcome,
    taskId: report.taskId,
  });
  res.json({ report });
});

/* ------------------------------------------------------------------ */
/* OTP log — because there is no SMS gateway on a laptop               */
/* ------------------------------------------------------------------ */

router.get("/otp-log", (_req, res) => {
  const codes = db.otps
    .filter((o) => o.purpose !== "signup-ticket")
    .slice(-40)
    .reverse()
    .map((o) => ({
      id: o.id,
      phone: o.phone,
      // Once codes really are texted, showing them here would let an admin walk
      // into any account. They stay visible only while there is no other way to
      // read them.
      code: o.delivered ? "••••••" : o.code,
      delivered: !!o.delivered,
      purpose: o.purpose,
      consumed: o.consumed,
      createdAt: o.createdAt,
      expiresAt: o.expiresAt,
      expired: new Date(o.expiresAt) < new Date(),
    }));
  res.json({ codes, smsEnabled: smsEnabled() });
});

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

router.get("/tasks", (_req, res) => {
  const tasks = db.tasks
    .filter((t) => !t.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => ({
      id: t.id,
      title: t.title,
      tag: t.tag,
      status: t.status,
      budget: t.budget,
      poster: byId("users", t.posterId)?.name ?? "—",
      acceptor: t.acceptorId ? (byId("users", t.acceptorId)?.name ?? "—") : null,
      milestones: (t.milestones ?? []).length,
      approved: (t.milestones ?? []).filter((m) => m.status === "approved").length,
      lateEvents: (t.lateEvents ?? []).length,
      escrow: t.escrow,
      createdAt: t.createdAt,
    }));
  res.json({ tasks });
});

export default router;
