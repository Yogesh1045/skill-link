import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  Send, Paperclip, X, MessageCircle, Loader2, ArrowLeft, FileVideo,
  CheckCircle2, Video, ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { on, emit } from "@/lib/socket";
import { assetUrl } from "@/lib/config";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageTransition } from "@/components/motion";
import { Avatar, EmptyState, VerifiedBadge, timeAgo } from "@/components/common";
import { cn } from "@/lib/utils";
import type { Conversation, Message } from "@/lib/types";

/**
 * Chat between a poster and whoever is doing their task.
 *
 * This is also where proof of progress shows up: submitting a milestone posts
 * into the thread, so the conversation stays the single record of what happened
 * and when.
 */
export default function Messages() {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const { conversations, refreshConversations, loading } = useApp();

  const active = conversations.find((c) => c.id === conversationId) ?? null;

  return (
    <PageTransition>
      <div className="mx-auto h-[calc(100vh-4rem)] max-w-6xl px-0 sm:px-6 lg:px-8">
        <div className="grid h-full sm:py-6 lg:grid-cols-[320px_1fr] lg:gap-6">
          {/* Thread list */}
          <aside
            className={cn(
              "flex min-h-0 flex-col overflow-hidden border-border bg-surface-1/40 sm:rounded-2xl sm:border",
              conversationId ? "hidden lg:flex" : "flex",
            )}
          >
            <div className="border-b border-border px-5 py-4">
              <h1 className="font-display text-lg font-bold text-foreground">Messages</h1>
              <p className="text-xs text-muted-foreground">
                {conversations.length} conversation{conversations.length === 1 ? "" : "s"}
              </p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {loading ? (
                <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
              ) : conversations.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-muted-foreground">
                  Conversations start when a poster hires someone for a task.
                </p>
              ) : (
                conversations.map((conversation) => (
                  <button
                    key={conversation.id}
                    onClick={() => navigate(`/messages/${conversation.id}`)}
                    className={cn(
                      "flex w-full items-start gap-3 border-b border-border/60 px-5 py-4 text-left transition-colors hover:bg-surface-2",
                      conversation.id === conversationId && "bg-surface-2",
                    )}
                  >
                    <Avatar user={conversation.with} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-semibold text-foreground">{conversation.with?.name}</p>
                        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                          {timeAgo(conversation.lastMessageAt)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-primary">{conversation.taskTitle}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{conversation.lastMessage}</p>
                    </div>
                    {conversation.unread > 0 && (
                      <span className="mt-1 shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                        {conversation.unread}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </aside>

          {/* Thread */}
          <section
            className={cn(
              "min-h-0 overflow-hidden border-border bg-surface-1/40 sm:rounded-2xl sm:border",
              conversationId ? "flex flex-col" : "hidden lg:flex lg:items-center lg:justify-center",
            )}
          >
            {conversationId ? (
              <Thread
                key={conversationId}
                conversationId={conversationId}
                conversation={active}
                onBack={() => navigate("/messages")}
                onActivity={refreshConversations}
              />
            ) : (
              <EmptyState
                icon={MessageCircle}
                title="Pick a conversation"
                description="Chats appear here once you're working with someone on a task."
              />
            )}
          </section>
        </div>
      </div>
    </PageTransition>
  );
}

/* ------------------------------------------------------------------ */

function Thread({
  conversationId, conversation, onBack, onActivity,
}: {
  conversationId: string;
  conversation: Conversation | null;
  onBack: () => void;
  onActivity: () => void;
}) {
  const { account } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [header, setHeader] = useState<Conversation | null>(conversation);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.chat.thread(conversationId);
      setMessages(result.messages);
      setHeader(result.conversation);
      onActivity();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't open that conversation.");
    } finally {
      setLoading(false);
    }
  }, [conversationId, onActivity]);

  useEffect(() => { load(); }, [load]);

  // Join the room so messages arrive without polling, and leave on the way out.
  useEffect(() => {
    emit("conversation:join", conversationId);

    const offMessage = on<Message>("message:new", (message) => {
      if (message.conversationId !== conversationId) return;
      setMessages((prev) =>
        prev.some((m) => m.id === message.id)
          ? prev
          : [...prev, { ...message, isOwn: message.senderId === account?.id }],
      );
      api.chat.markRead(conversationId).catch(() => {});
    });

    const offTyping = on<{ conversationId: string; typing: boolean }>("typing", (payload) => {
      if (payload.conversationId === conversationId) setPeerTyping(payload.typing);
    });

    return () => {
      emit("conversation:leave", conversationId);
      offMessage();
      offTyping();
    };
  }, [conversationId, account?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, peerTyping]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!draft.trim() && !files.length) || sending) return;

    setSending(true);
    try {
      if (files.length) {
        const form = new FormData();
        form.set("body", draft.trim());
        for (const file of files) form.append("attachments", file);
        await api.chat.send(conversationId, form);
      } else {
        await api.chat.send(conversationId, draft.trim());
      }
      setDraft("");
      setFiles([]);
      // The socket echo adds it to the list, so nothing is appended here.
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send that.");
    } finally {
      setSending(false);
    }
  };

  const person = header?.with ?? conversation?.with;

  return (
    <>
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <button onClick={onBack} className="text-muted-foreground hover:text-foreground lg:hidden" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Avatar user={person} size={38} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Link to={person ? `/profile/${person.id}` : "#"} className="truncate font-semibold text-foreground hover:text-primary">
              {person?.name}
            </Link>
            <VerifiedBadge verified={!!person?.verified} />
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {peerTyping ? <span className="text-primary">typing…</span> : header?.taskTitle}
          </p>
        </div>
        {header?.taskId && (
          <Button asChild size="sm" variant="outline">
            <Link to={`/task/${header.taskId}`}>
              <ExternalLink className="h-3.5 w-3.5" /> Task
            </Link>
          </Button>
        )}
      </div>

      {/* Messages */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
        ) : (
          messages.map((message) => <Bubble key={message.id} message={message} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form onSubmit={send} className="border-t border-border px-4 py-3">
        {files.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2">
            {files.map((file, index) => (
              <li key={index} className="flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
                <Paperclip className="h-3 w-3 text-primary" />
                <span className="max-w-[140px] truncate">{file.name}</span>
                <button type="button" onClick={() => setFiles((f) => f.filter((_, i) => i !== index))} aria-label={`Remove ${file.name}`}>
                  <X className="h-3 w-3 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center gap-2">
          <label className="shrink-0 cursor-pointer rounded-lg p-2 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground">
            <Paperclip className="h-5 w-5" />
            <input
              type="file"
              multiple
              accept="image/*,video/*,application/pdf"
              className="hidden"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))}
            />
          </label>

          <Input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              emit("typing", { conversationId, typing: e.target.value.length > 0 });
            }}
            onBlur={() => emit("typing", { conversationId, typing: false })}
            placeholder="Write a message…"
            className="h-11 rounded-xl"
          />

          <Button type="submit" variant="gradient" size="icon" className="h-11 w-11 shrink-0" disabled={sending}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </form>
    </>
  );
}

function Bubble({ message }: { message: Message }) {
  // System notes (assignment, hand-offs) read as narration, not as either side.
  if (message.kind === "system") {
    return (
      <p className="mx-auto max-w-md rounded-full bg-surface-2 px-4 py-1.5 text-center text-xs text-muted-foreground">
        {message.body}
      </p>
    );
  }

  const own = message.isOwn;

  return (
    <div className={cn("flex", own ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[78%] rounded-2xl px-4 py-2.5",
          own
            ? "bg-gradient-brand text-primary-foreground"
            : "border border-border bg-surface-2 text-foreground",
          message.kind === "proof" && "border border-success/40 bg-success/[0.08] text-foreground",
        )}
      >
        {message.kind === "proof" && (
          <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-success">
            <CheckCircle2 className="h-3 w-3" />
            Progress: {message.meta?.milestoneTitle}
          </p>
        )}

        {message.body && <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.body}</p>}

        {message.meta?.meetingLink && (
          <a
            href={message.meta.meetingLink}
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold underline"
          >
            <Video className="h-3 w-3" /> Join meeting
          </a>
        )}

        {message.attachments && message.attachments.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {message.attachments.map((file) => (
              <a
                key={file.id}
                href={assetUrl(file.url)}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-lg border border-border/50"
              >
                {file.kind === "image" ? (
                  <img src={assetUrl(file.url)} alt={file.name} className="h-28 w-28 object-cover" />
                ) : (
                  <span className="flex h-28 w-28 flex-col items-center justify-center gap-1 bg-background/40 text-xs">
                    {file.kind === "video" ? <FileVideo className="h-6 w-6" /> : <Paperclip className="h-6 w-6" />}
                    <span className="px-1 text-center leading-tight">{file.kind}</span>
                  </span>
                )}
              </a>
            ))}
          </div>
        )}

        <p className={cn("mt-1 text-[10px]", own ? "text-primary-foreground/70" : "text-muted-foreground")}>
          {timeAgo(message.createdAt)}
        </p>
      </div>
    </div>
  );
}
