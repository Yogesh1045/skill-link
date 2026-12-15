import { Router } from "express";
import { db, byId, filter, insert, remove, save } from "../store.js";
import { requireAuth } from "../auth.js";
import { id, now, distanceKm, RADIUS_KM, clamp } from "../util.js";
import {
  publicTask, publicUser, canAcceptTasks, notify, ledger,
  applyStrike, applyLateness, recomputeRating,
} from "../model.js";
import { upload, describeFile } from "../uploads.js";
import { toUser, toUsers, toEveryone, toConversation } from "../realtime.js";

const router = Router();

export const TAGS = ["Technical", "Creative", "Manual", "Tutoring", "Consultation", "Delivery", "Household", "Other"];
const WORK_MODES = ["online", "in_person", "hybrid"];
const URGENCIES = ["flexible", "soon", "urgent"];

/* ------------------------------------------------------------------ */
/* Derived milestone state                                             */
/* ------------------------------------------------------------------ */

/**
 * The status bar is stored plainly; anything time-dependent is computed on read
 * so an overdue milestone turns red the moment its deadline passes, without a
 * cron job poking at the database.
 */
function decorateMilestones(task) {
  const stamp = Date.now();
  return (task.milestones ?? []).map((m) => {
    const overdue =
      m.dueAt && new Date(m.dueAt).getTime() < stamp && !["approved"].includes(m.status);
    return {
      ...m,
      overdue,
      hoursRemaining: m.dueAt ? (new Date(m.dueAt).getTime() - stamp) / 3600000 : null,
    };
  });
}

function progressOf(task) {
  const list = task.milestones ?? [];
  if (!list.length) return 0;
  return Math.round((list.filter((m) => m.status === "approved").length / list.length) * 100);
}

/**
 * "for over three times ... the task bar enables a option like report for too
 * late". Lateness means a deadline was missed — which is a different thing from
 * work being rejected, so only genuine deadline misses count here: proof handed
 * in after the clock ran out, plus anything sitting overdue right now.
 */
function lateState(task) {
  const events = task.lateEvents ?? [];
  const overdueNow = decorateMilestones(task).filter((m) => m.overdue).length;
  const total = events.length + overdueNow;
  return {
    lateCount: total,
    lateEvents: events,
    overdueCount: overdueNow,
    // "or getting a little late" — one live overdue step is enough to report.
    canReportLate: total >= 1,
    // "for over three times the task poster could mark as not approved".
    canMarkNotApproved: total >= 3,
  };
}

function registerLateEvent(task, { milestoneId, note }) {
  task.lateEvents = task.lateEvents ?? [];
  task.lateEvents.push({ id: id("late"), milestoneId, note, at: now() });
  save();
  return task.lateEvents.length;
}

/** Everything a client needs to render a task, including its status bar. */
function view(task, viewer) {
  return {
    ...publicTask(task, viewer),
    milestones: decorateMilestones(task),
    progress: progressOf(task),
    ...lateState(task),
  };
}

const partiesOf = (task) => [task.posterId, task.acceptorId].filter(Boolean);

function pushTaskUpdate(task) {
  for (const userId of partiesOf(task)) {
    const user = byId("users", userId);
    toUser(userId, "task:update", view(task, user));
  }
  if (task.conversationId) toConversation(task.conversationId, "task:update", { taskId: task.id });
}

/* ------------------------------------------------------------------ */
/* Reading tasks                                                       */
/* ------------------------------------------------------------------ */

/** The neighbourhood feed: open tasks within 3 km of where the viewer stands. */
router.get("/feed", requireAuth, (req, res) => {
  const radius = clamp(Number(req.query.radius) || RADIUS_KM, 0.5, RADIUS_KM);
  const viewer = req.user;

  if (!viewer.location)
    return res.json({
      tasks: [],
      radius,
      needsLocation: true,
      message: "Turn on location to see tasks around you.",
    });

  const others = db.tasks
    .filter((t) => t.status === "open" && t.posterId !== viewer.id && !t.deletedAt)
    .map((t) => ({ task: t, km: distanceKm(viewer.location, t.location) }))
    .sort((a, b) => a.km - b.km);

  const tasks = others.filter(({ km }) => km <= radius).map(({ task }) => view(task, viewer));

  /**
   * Why the feed is empty, when it is.
   *
   * Two rules quietly remove everything: your own tasks never appear here (you
   * cannot apply to them), and anything past the radius is cut. Both are right,
   * but "nothing posted nearby" describes neither, and the honest answer —
   * "the nearest one is 8.9 km away" — is the difference between a screen that
   * looks broken and one that tells you to widen the radius or move.
   */
  const empty = tasks.length === 0;

  res.json({
    tasks,
    radius,
    needsLocation: false,
    // Rounded: the exact figure is derived from a location we deliberately blur.
    nearestKm: empty && others.length ? Math.round(others[0].km * 10) / 10 : null,
    ownOpenCount: empty
      ? db.tasks.filter((t) => t.posterId === viewer.id && t.status === "open" && !t.deletedAt).length
      : 0,
  });
});

router.get("/mine", requireAuth, (req, res) => {
  const tasks = db.tasks
    .filter((t) => t.posterId === req.user.id && !t.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => view(t, req.user));
  res.json({ tasks });
});

router.get("/assigned", requireAuth, (req, res) => {
  const tasks = db.tasks
    .filter((t) => t.acceptorId === req.user.id && !t.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => view(t, req.user));
  res.json({ tasks });
});

router.get("/applied", requireAuth, (req, res) => {
  const taskIds = new Set(filter("applications", (a) => a.userId === req.user.id).map((a) => a.taskId));
  const tasks = db.tasks.filter((t) => taskIds.has(t.id) && !t.deletedAt).map((t) => view(t, req.user));
  res.json({ tasks });
});

router.get("/:id", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task || task.deletedAt) return res.status(404).json({ error: "Task not found." });

  // Views only count from people who aren't the owner.
  if (task.posterId !== req.user.id) {
    task.viewedBy = task.viewedBy ?? [];
    if (!task.viewedBy.includes(req.user.id)) {
      task.viewedBy.push(req.user.id);
      task.views = task.viewedBy.length;
      save();
      toUser(task.posterId, "task:update", view(task, byId("users", task.posterId)));
    }
  }
  res.json({ task: view(task, req.user) });
});

/* ------------------------------------------------------------------ */
/* Posting a task                                                      */
/* ------------------------------------------------------------------ */

router.post("/", requireAuth, (req, res) => {
  const b = req.body ?? {};
  const title = String(b.title ?? "").trim();
  const description = String(b.description ?? "").trim();

  if (title.length < 5) return res.status(400).json({ error: "Give the task a title of at least 5 characters." });
  if (description.length < 15) return res.status(400).json({ error: "Describe the task in a little more detail." });
  if (!TAGS.includes(b.tag)) return res.status(400).json({ error: "Pick a valid tag." });
  const budget = Number(b.budget);
  if (!Number.isFinite(budget) || budget <= 0) return res.status(400).json({ error: "Enter a budget." });
  if (!b.dueDate) return res.status(400).json({ error: "Pick a due date." });

  const location =
    b.location?.lat != null
      ? { lat: Number(b.location.lat), lng: Number(b.location.lng), label: b.location.label ?? null }
      : req.user.location;
  if (!location?.lat)
    return res.status(400).json({ error: "Set a location for the task so nearby people can find it." });

  const task = insert("tasks", {
    id: id("tsk"),
    posterId: req.user.id,
    acceptorId: null,
    conversationId: null,
    title,
    description,
    tag: b.tag,
    skills: Array.isArray(b.skills) ? b.skills.slice(0, 12) : [],
    budget,
    currency: "INR",
    location,
    dueDate: b.dueDate,
    workMode: WORK_MODES.includes(b.workMode) ? b.workMode : "in_person",
    urgency: URGENCIES.includes(b.urgency) ? b.urgency : "flexible",
    status: "open",
    milestones: [],
    milestonesAgreed: false,
    lateEvents: [],
    escrow: { funded: false, amount: 0, releasedAt: null },
    views: 0,
    viewedBy: [],
    createdAt: now(),
  });

  // Everyone online hears about it; each client keeps only what falls inside
  // its own 3 km, which is also re-checked server-side on every feed request.
  toEveryone("task:new", { taskId: task.id, location: publicTask(task).location });
  res.status(201).json({ task: view(task, req.user) });
});

router.patch("/:id", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster can edit this." });
  if (["completed", "paid"].includes(task.status))
    return res.status(400).json({ error: "A finished task can't be edited." });

  const allowed = ["title", "description", "tag", "skills", "budget", "dueDate", "workMode", "urgency", "status"];
  for (const key of allowed) if (key in (req.body ?? {})) task[key] = req.body[key];
  if (req.body?.location?.lat != null) task.location = req.body.location;
  save();

  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

router.delete("/:id", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster can delete this." });
  if (task.acceptorId && !["completed", "cancelled"].includes(task.status))
    return res.status(400).json({ error: "Cancel the assignment before deleting." });

  task.deletedAt = now();
  save();
  toEveryone("task:removed", { taskId: task.id });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Applying and assigning                                              */
/* ------------------------------------------------------------------ */

router.post("/:id/apply", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task || task.deletedAt) return res.status(404).json({ error: "Task not found." });
  if (task.status !== "open") return res.status(400).json({ error: "This task is no longer open." });
  if (task.posterId === req.user.id) return res.status(400).json({ error: "You posted this task." });
  if (!canAcceptTasks(req.user))
    return res.status(403).json({
      error: "Your acceptor profile needs admin approval before you can take on tasks.",
      needsApproval: true,
    });
  if (filter("applications", (a) => a.taskId === task.id && a.userId === req.user.id).length)
    return res.status(409).json({ error: "You already applied." });

  const km = distanceKm(req.user.location, task.location);
  if (km > RADIUS_KM)
    return res.status(403).json({ error: `This task is outside your ${RADIUS_KM} km area.` });

  const application = insert("applications", {
    id: id("app"),
    taskId: task.id,
    userId: req.user.id,
    message: String(req.body?.message ?? "").trim().slice(0, 600),
    quote: req.body?.quote ? Number(req.body.quote) : null,
    status: "pending",
    createdAt: now(),
  });

  notify(task.posterId, {
    type: "application",
    title: "Someone wants your task",
    body: `${req.user.name} applied to "${task.title}".`,
    taskId: task.id,
  });
  toUser(task.posterId, "application:new", {
    taskId: task.id,
    application: { ...application, user: publicUser(req.user, byId("users", task.posterId)) },
  });
  pushTaskUpdate(task);

  res.status(201).json({ application });
});

router.post("/:id/applications/:appId/:decision", requireAuth, (req, res) => {
  const { decision } = req.params;
  if (!["accept", "decline"].includes(decision))
    return res.status(400).json({ error: "Unknown decision." });

  const task = byId("tasks", req.params.id);
  const application = byId("applications", req.params.appId);
  if (!task || !application || application.taskId !== task.id)
    return res.status(404).json({ error: "Application not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster decides." });

  if (decision === "decline") {
    application.status = "declined";
    save();
    notify(application.userId, {
      type: "application_declined",
      title: "Application declined",
      body: `"${task.title}" went another way.`,
      taskId: task.id,
    });
    /**
     * `reason` is what lets the apps say something useful instead of silently
     * refreshing a list. A declined applicant and one who simply lost the task
     * to somebody faster are in different situations, and the wording should
     * not be the same.
     */
    toUser(application.userId, "application:update", {
      application,
      reason: "declined",
      taskId: task.id,
      taskTitle: task.title,
    });
    return res.json({ application });
  }

  if (task.acceptorId) return res.status(400).json({ error: "This task already has someone on it." });

  application.status = "accepted";
  task.acceptorId = application.userId;
  task.status = "assigned";
  task.assignedAt = now();

  // Everyone else who applied learns straight away.
  for (const other of filter("applications", (a) => a.taskId === task.id && a.id !== application.id)) {
    other.status = "closed";
    toUser(other.userId, "application:update", {
      application: other,
      reason: "assigned_elsewhere",
      taskId: task.id,
      taskTitle: task.title,
    });
    notify(other.userId, {
      type: "application_closed",
      title: "Task already assigned",
      body: `"${task.title}" has been assigned to someone else.`,
      taskId: task.id,
    });
  }

  // The two of them get a room to work the status bar out in.
  const conversation = insert("conversations", {
    id: id("cnv"),
    taskId: task.id,
    participantIds: [task.posterId, task.acceptorId],
    lastMessage: "Task assigned — agree the progress steps here.",
    lastMessageAt: now(),
    unread: { [task.posterId]: 0, [task.acceptorId]: 1 },
    createdAt: now(),
  });
  task.conversationId = conversation.id;

  insert("messages", {
    id: id("msg"),
    conversationId: conversation.id,
    senderId: null,
    kind: "system",
    body: `${req.user.name} assigned this task to ${byId("users", task.acceptorId).name}. Agree the progress steps, then work through them one by one.`,
    createdAt: now(),
  });
  save();

  notify(task.acceptorId, {
    type: "assigned",
    title: "You got the task",
    body: `"${task.title}" is yours. Open the chat to agree the steps.`,
    taskId: task.id,
    conversationId: conversation.id,
  });
  toUsers(partiesOf(task), "conversation:new", { conversationId: conversation.id, taskId: task.id });
  pushTaskUpdate(task);

  res.json({ application, task: view(task, req.user) });
});

/* ------------------------------------------------------------------ */
/* The progress status bar                                             */
/* ------------------------------------------------------------------ */

/**
 * The poster lays out the steps and how long each one gets. The acceptor can
 * push back (see /amend below) until both sides agree — the blueprint's "they
 * can talk it out of how the status bar should carry out the task".
 */
router.put("/:id/milestones", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.posterId !== req.user.id)
    return res.status(403).json({ error: "Only the poster sets the progress steps." });

  const incoming = Array.isArray(req.body?.milestones) ? req.body.milestones : [];
  if (!incoming.length) return res.status(400).json({ error: "Add at least one step." });

  const existing = new Map((task.milestones ?? []).map((m) => [m.id, m]));
  task.milestones = incoming.slice(0, 12).map((m, index) => {
    const prior = existing.get(m.id);
    const durationHours = Math.max(1, Number(m.durationHours) || 24);
    return {
      id: prior?.id ?? id("mls"),
      order: index,
      title: String(m.title ?? `Step ${index + 1}`).trim(),
      description: String(m.description ?? "").trim(),
      durationHours,
      dueAt: m.dueAt ?? prior?.dueAt ?? new Date(Date.now() + durationHours * 3600000).toISOString(),
      amount: m.amount != null ? Number(m.amount) : (prior?.amount ?? null),
      // Approved work is never silently reset by an edit.
      status: prior?.status === "approved" ? "approved" : (prior?.status ?? "pending"),
      proofs: prior?.proofs ?? [],
      submittedAt: prior?.submittedAt ?? null,
      approvedAt: prior?.approvedAt ?? null,
      rejectionNote: prior?.rejectionNote ?? null,
      amendRequest: prior?.amendRequest ?? null,
      rejections: prior?.rejections ?? 0,
    };
  });
  task.milestonesAgreed = false;
  if (task.status === "assigned") task.status = "in_progress";
  save();

  if (task.acceptorId) {
    notify(task.acceptorId, {
      type: "milestones_set",
      title: "Progress steps updated",
      body: `Review the steps for "${task.title}" and accept or ask for changes.`,
      taskId: task.id,
    });
  }
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

/** The acceptor agreeing to the structure, or asking for it to be amplified. */
router.post("/:id/milestones/agree", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.acceptorId !== req.user.id) return res.status(403).json({ error: "Only the acceptor agrees." });
  if (!task.milestones?.length) return res.status(400).json({ error: "There are no steps to agree to yet." });

  task.milestonesAgreed = true;
  task.status = "in_progress";
  // The clock on each step starts when both sides have signed off, not when the
  // poster first typed them in.
  let cursor = Date.now();
  for (const m of task.milestones) {
    if (m.status === "approved") continue;
    cursor += m.durationHours * 3600000;
    m.dueAt = new Date(cursor).toISOString();
  }
  save();

  notify(task.posterId, {
    type: "milestones_agreed",
    title: "Steps agreed",
    body: `${req.user.name} accepted the progress steps for "${task.title}".`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

router.post("/:id/milestones/:mid/amend", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  const milestone = task?.milestones?.find((m) => m.id === req.params.mid);
  if (!task || !milestone) return res.status(404).json({ error: "Step not found." });
  if (task.acceptorId !== req.user.id)
    return res.status(403).json({ error: "Only the acceptor can ask for a change." });

  milestone.amendRequest = {
    note: String(req.body?.note ?? "").trim().slice(0, 600),
    suggestedHours: req.body?.suggestedHours ? Number(req.body.suggestedHours) : null,
    at: now(),
  };
  task.milestonesAgreed = false;
  save();

  notify(task.posterId, {
    type: "amend_requested",
    title: "Change requested to a step",
    body: `${req.user.name} asked to amplify "${milestone.title}".`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

/* ------------------------------------------------------------------ */
/* Proof of work                                                       */
/* ------------------------------------------------------------------ */

/**
 * "the other person who is doing the task have to post the task status ... or
 * any meeting or a photo or the video of the task". Proof lands here, gets
 * mirrored into the chat, and the poster reviews it.
 */
router.post("/:id/milestones/:mid/submit", requireAuth, upload.array("proof", 5), (req, res) => {
  const task = byId("tasks", req.params.id);
  const milestone = task?.milestones?.find((m) => m.id === req.params.mid);
  if (!task || !milestone) return res.status(404).json({ error: "Step not found." });
  if (task.acceptorId !== req.user.id)
    return res.status(403).json({ error: "Only the acceptor submits progress." });
  if (milestone.status === "approved")
    return res.status(400).json({ error: "That step is already approved." });

  const note = String(req.body?.note ?? "").trim();
  const meetingLink = String(req.body?.meetingLink ?? "").trim();
  const files = (req.files ?? []).map((f) => ({ id: id("prf"), ...describeFile(f), at: now() }));
  if (!files.length && !note && !meetingLink)
    return res.status(400).json({ error: "Attach a photo, a video, a meeting link or a note." });

  const wasOverdue = milestone.dueAt && new Date(milestone.dueAt).getTime() < Date.now();

  milestone.proofs = [
    ...(milestone.proofs ?? []),
    { id: id("sub"), note, meetingLink: meetingLink || null, files, submittedAt: now(), late: !!wasOverdue },
  ];
  milestone.status = "submitted";
  milestone.submittedAt = now();
  milestone.rejectionNote = null;

  if (wasOverdue) registerLateEvent(task, { milestoneId: milestone.id, note: "Submitted after the deadline" });
  save();

  // The proof shows up in the conversation as well, so the thread stays the
  // single record of what happened.
  if (task.conversationId) {
    const message = insert("messages", {
      id: id("msg"),
      conversationId: task.conversationId,
      senderId: req.user.id,
      kind: "proof",
      body: note || "Submitted proof of progress.",
      attachments: files,
      meta: { taskId: task.id, milestoneId: milestone.id, milestoneTitle: milestone.title, meetingLink: meetingLink || null },
      createdAt: now(),
    });
    toConversation(task.conversationId, "message:new", message);
    toUsers(partiesOf(task), "message:new", message);
  }

  notify(task.posterId, {
    type: "proof_submitted",
    title: "Progress submitted",
    body: `${req.user.name} submitted "${milestone.title}" for your approval.`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

/** The poster stepping the bar forward, one approval at a time. */
router.post("/:id/milestones/:mid/approve", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  const milestone = task?.milestones?.find((m) => m.id === req.params.mid);
  if (!task || !milestone) return res.status(404).json({ error: "Step not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster approves." });
  if (milestone.status !== "submitted")
    return res.status(400).json({ error: "Nothing has been submitted for that step yet." });

  milestone.status = "approved";
  milestone.approvedAt = now();
  save();

  const allDone = task.milestones.every((m) => m.status === "approved");
  if (allDone) task.status = "awaiting_payment";
  save();

  notify(task.acceptorId, {
    type: "proof_approved",
    title: allDone ? "All steps approved" : "Step approved",
    body: allDone
      ? `Every step of "${task.title}" is approved. Payment is next.`
      : `"${milestone.title}" was approved.`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

router.post("/:id/milestones/:mid/reject", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  const milestone = task?.milestones?.find((m) => m.id === req.params.mid);
  if (!task || !milestone) return res.status(404).json({ error: "Step not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster decides." });

  milestone.status = "rejected";
  milestone.rejectionNote = String(req.body?.note ?? "").trim();
  // A rejection is "not approved", not "late" — the two counters stay separate.
  milestone.rejections = (milestone.rejections ?? 0) + 1;
  save();

  notify(task.acceptorId, {
    type: "proof_rejected",
    title: "Step marked not approved",
    body: milestone.rejectionNote || `"${milestone.title}" needs another pass.`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

/* ------------------------------------------------------------------ */
/* TOO LATE and SCAM / FRAUD                                           */
/* ------------------------------------------------------------------ */

router.post("/:id/report", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });

  const kind = req.body?.kind;
  if (!["too_late", "scam"].includes(kind))
    return res.status(400).json({ error: "Report kind must be too_late or scam." });
  if (![task.posterId, task.acceptorId].includes(req.user.id))
    return res.status(403).json({ error: "Only the two people on this task can report it." });

  const accusedId = req.user.id === task.posterId ? task.acceptorId : task.posterId;
  if (!accusedId) return res.status(400).json({ error: "Nobody is assigned to this task." });

  if (kind === "too_late" && !lateState(task).canReportLate)
    return res.status(400).json({ error: "Nothing is overdue yet." });

  const report = insert("reports", {
    id: id("rpt"),
    kind,
    taskId: task.id,
    reporterId: req.user.id,
    accusedId,
    reason: String(req.body?.reason ?? "").trim().slice(0, 1000),
    status: "open",
    outcome: null,
    createdAt: now(),
  });

  const accused = byId("users", accusedId);
  let effect;
  if (kind === "too_late") {
    // Lateness dents the rating immediately; three of them become a strike.
    effect = applyLateness(accused, { taskId: task.id, reportId: report.id });
    report.status = "actioned";
    report.outcome = effect.escalated
      ? `Rating reduced and strike ${effect.strikes} applied for repeated lateness.`
      : "Rating reduced for lateness.";
  } else {
    // Fraud goes to the admin rather than auto-punishing on one person's word.
    report.status = "open";
    report.outcome = "Awaiting admin review.";
    effect = { strikes: accused.strikes ?? 0 };
    for (const admin of db.users.filter((u) => u.isAdmin)) {
      notify(admin.id, {
        type: "report",
        title: "Scam / fraud report filed",
        body: `${req.user.name} reported ${accused.name} on "${task.title}".`,
        taskId: task.id,
      });
      toUser(admin.id, "report:new", { report });
    }
  }
  save();

  notify(accusedId, {
    type: kind === "too_late" ? "reported_late" : "reported_scam",
    title: kind === "too_late" ? "Reported for being too late" : "Reported for scam / fraud",
    body: report.reason || `A report was filed on "${task.title}".`,
    taskId: task.id,
  });
  toUser(accusedId, "user:update", { userId: accusedId });
  pushTaskUpdate(task);

  res.status(201).json({ report, effect });
});

/* ------------------------------------------------------------------ */
/* Payment — simulated in-app escrow                                   */
/* ------------------------------------------------------------------ */

/**
 * No real money moves: this is an in-app ledger so the trust flow in the
 * blueprint (poster funds, work approved, then the acceptor is paid) can be
 * shown end to end. Swapping in a real gateway means replacing these two
 * handlers and nothing else.
 */
router.post("/:id/escrow/fund", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster funds this." });
  if (task.escrow?.funded) return res.status(400).json({ error: "Already funded." });

  const amount = Number(req.body?.amount ?? task.budget);
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: "Enter an amount." });
  if ((req.user.walletBalance ?? 0) < amount)
    return res.status(400).json({ error: "Not enough balance. Top up your wallet first.", needsTopUp: true });

  ledger(req.user.id, { type: "escrow_hold", amount: -amount, taskId: task.id, note: `Escrow for "${task.title}"` });
  task.escrow = { funded: true, amount, fundedAt: now(), releasedAt: null };
  save();

  notify(task.acceptorId, {
    type: "escrow_funded",
    title: "Payment secured",
    body: `₹${amount} is held in escrow for "${task.title}".`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user), wallet: req.user.walletBalance });
});

router.post("/:id/escrow/release", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.posterId !== req.user.id) return res.status(403).json({ error: "Only the poster releases payment." });
  if (!task.escrow?.funded) return res.status(400).json({ error: "Nothing is in escrow." });
  if (task.escrow.releasedAt) return res.status(400).json({ error: "Already paid out." });
  if (!task.milestones?.every((m) => m.status === "approved"))
    return res.status(400).json({ error: "Approve every step before releasing payment." });

  ledger(task.acceptorId, {
    type: "payout",
    amount: task.escrow.amount,
    taskId: task.id,
    note: `Payment for "${task.title}"`,
  });
  task.escrow.releasedAt = now();
  task.status = "completed";
  task.completedAt = now();

  const acceptor = byId("users", task.acceptorId);
  acceptor.completedTasks = (acceptor.completedTasks ?? 0) + 1;
  save();

  notify(task.acceptorId, {
    type: "paid",
    title: "You've been paid",
    body: `₹${task.escrow.amount} for "${task.title}" landed in your wallet.`,
    taskId: task.id,
  });
  pushTaskUpdate(task);
  res.json({ task: view(task, req.user) });
});

/* ------------------------------------------------------------------ */
/* Reviews                                                             */
/* ------------------------------------------------------------------ */

router.post("/:id/review", requireAuth, (req, res) => {
  const task = byId("tasks", req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (![task.posterId, task.acceptorId].includes(req.user.id))
    return res.status(403).json({ error: "Only the two people on this task can review." });
  if (task.status !== "completed") return res.status(400).json({ error: "Finish the task first." });

  const stars = clamp(Number(req.body?.stars) || 0, 1, 5);
  const revieweeId = req.user.id === task.posterId ? task.acceptorId : task.posterId;
  if (filter("reviews", (r) => r.taskId === task.id && r.reviewerId === req.user.id).length)
    return res.status(409).json({ error: "You already reviewed this task." });

  const review = insert("reviews", {
    id: id("rev"),
    taskId: task.id,
    taskTitle: task.title,
    reviewerId: req.user.id,
    reviewerName: req.user.name,
    revieweeId,
    stars,
    comment: String(req.body?.comment ?? "").trim().slice(0, 800),
    createdAt: now(),
  });
  recomputeRating(revieweeId);

  notify(revieweeId, {
    type: "review",
    title: `${stars}★ review received`,
    body: review.comment || `${req.user.name} reviewed your work on "${task.title}".`,
    taskId: task.id,
  });
  toUser(revieweeId, "user:update", { userId: revieweeId });
  res.status(201).json({ review });
});

export { view as taskView };
export default router;
