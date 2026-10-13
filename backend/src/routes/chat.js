import { Router } from "express";
import { db, byId, filter, insert, save } from "../store.js";
import { requireAuth } from "../auth.js";
import { id, now } from "../util.js";
import { publicUser, notify } from "../model.js";
import { upload, describeFile } from "../uploads.js";
import { toConversation, toUsers } from "../realtime.js";

const router = Router();

const isMember = (conversation, userId) => conversation?.participantIds?.includes(userId);

/** A conversation as the requesting side sees it: the other person, not a list. */
function view(conversation, viewer) {
  const otherId = conversation.participantIds.find((p) => p !== viewer.id);
  const other = byId("users", otherId);
  const task = conversation.taskId ? byId("tasks", conversation.taskId) : null;
  return {
    id: conversation.id,
    taskId: conversation.taskId,
    taskTitle: task?.title ?? "Direct message",
    taskStatus: task?.status ?? null,
    with: publicUser(other, viewer),
    lastMessage: conversation.lastMessage,
    lastMessageAt: conversation.lastMessageAt,
    unread: conversation.unread?.[viewer.id] ?? 0,
    createdAt: conversation.createdAt,
  };
}

router.get("/conversations", requireAuth, (req, res) => {
  const conversations = db.conversations
    .filter((c) => isMember(c, req.user.id))
    .sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""))
    .map((c) => view(c, req.user));
  res.json({ conversations });
});

router.get("/conversations/:id", requireAuth, (req, res) => {
  const conversation = byId("conversations", req.params.id);
  if (!conversation || !isMember(conversation, req.user.id))
    return res.status(404).json({ error: "Conversation not found." });

  const messages = filter("messages", (m) => m.conversationId === conversation.id).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );

  conversation.unread = { ...conversation.unread, [req.user.id]: 0 };
  save();

  res.json({
    conversation: view(conversation, req.user),
    messages: messages.map((m) => ({ ...m, isOwn: m.senderId === req.user.id })),
  });
});

/** Start (or reuse) a thread — used when messaging someone off a profile card. */
router.post("/conversations", requireAuth, (req, res) => {
  const otherId = String(req.body?.userId ?? "");
  const other = byId("users", otherId);
  if (!other || other.id === req.user.id) return res.status(400).json({ error: "Pick someone to message." });

  const taskId = req.body?.taskId ?? null;
  const existing = db.conversations.find(
    (c) => isMember(c, req.user.id) && isMember(c, otherId) && (c.taskId ?? null) === taskId,
  );
  if (existing) return res.json({ conversation: view(existing, req.user) });

  const conversation = insert("conversations", {
    id: id("cnv"),
    taskId,
    participantIds: [req.user.id, otherId],
    lastMessage: "Conversation started",
    lastMessageAt: now(),
    unread: { [req.user.id]: 0, [otherId]: 0 },
    createdAt: now(),
  });
  toUsers([req.user.id, otherId], "conversation:new", { conversationId: conversation.id, taskId });
  res.status(201).json({ conversation: view(conversation, req.user) });
});

router.post("/conversations/:id/messages", requireAuth, upload.array("attachments", 5), (req, res) => {
  const conversation = byId("conversations", req.params.id);
  if (!conversation || !isMember(conversation, req.user.id))
    return res.status(404).json({ error: "Conversation not found." });

  const body = String(req.body?.body ?? "").trim();
  const attachments = (req.files ?? []).map((f) => ({ id: id("att"), ...describeFile(f) }));
  if (!body && !attachments.length) return res.status(400).json({ error: "Nothing to send." });

  const message = insert("messages", {
    id: id("msg"),
    conversationId: conversation.id,
    senderId: req.user.id,
    senderName: req.user.name,
    kind: attachments.length ? "media" : "text",
    body,
    attachments,
    createdAt: now(),
  });

  conversation.lastMessage = body || `Sent ${attachments.length} attachment(s)`;
  conversation.lastMessageAt = message.createdAt;
  for (const participant of conversation.participantIds) {
    if (participant === req.user.id) continue;
    conversation.unread = { ...conversation.unread, [participant]: (conversation.unread?.[participant] ?? 0) + 1 };
    notify(participant, {
      type: "message",
      title: `New message from ${req.user.name}`,
      body: conversation.lastMessage.slice(0, 120),
      conversationId: conversation.id,
      taskId: conversation.taskId,
    });
  }
  save();

  // Both the open thread and the person's own room get it, so an unopened
  // conversation still bumps its unread badge live.
  toConversation(conversation.id, "message:new", message);
  toUsers(conversation.participantIds, "message:new", message);

  res.status(201).json({ message: { ...message, isOwn: true } });
});

router.post("/conversations/:id/read", requireAuth, (req, res) => {
  const conversation = byId("conversations", req.params.id);
  if (!conversation || !isMember(conversation, req.user.id))
    return res.status(404).json({ error: "Conversation not found." });
  conversation.unread = { ...conversation.unread, [req.user.id]: 0 };
  save();
  res.json({ ok: true });
});

export default router;
