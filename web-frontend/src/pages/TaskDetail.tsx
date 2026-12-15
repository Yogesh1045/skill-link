import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft, MapPin, CalendarClock, Eye, Users2, MessageCircle, Loader2,
  Plus, X, Upload, Check, ThumbsDown, AlertTriangle, ShieldAlert, Clock,
  IndianRupee, Trash2, Send, Star, FileVideo, FileImage, Paperclip, Video,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { on } from "@/lib/socket";
import { assetUrl } from "@/lib/config";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { PageTransition } from "@/components/motion";
import {
  TagBadge, StatusBadge, UrgencyBadge, ProgressBar, Avatar, RatingStars,
  VerifiedBadge, StrikeBadge, milestoneMeta, money, timeAgo, dateShort,
  deadlineLabel, workModeMeta,
} from "@/components/common";
import { cn } from "@/lib/utils";
import type { Milestone, Task } from "@/lib/types";

/**
 * One task, end to end.
 *
 * This is where the blueprint's core loop lives: the poster lays out a progress
 * status bar, the acceptor agrees to it or asks for it to be amplified, then
 * work is submitted step by step with a photo, video, meeting link or note, and
 * approved one segment at a time until payment is released.
 */
export default function TaskDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { account } = useAuth();
  const { refreshMyTasks, refreshWallet, wallet } = useApp();

  const [task, setTask] = useState<Task | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const { task: next } = await api.tasks.one(id);
      setTask(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load this task.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // The other side approving a step, or applying, lands here without a refresh.
  useEffect(() => {
    const off = on<Task>("task:update", (incoming) => {
      if (incoming?.id === id) setTask(incoming);
    });
    const offApp = on("application:new", () => load());
    return () => { off(); offApp(); };
  }, [id, load]);

  const after = async (next?: Task) => {
    if (next) setTask(next); else await load();
    refreshMyTasks();
    refreshWallet();
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !task) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <p className="font-display text-xl font-bold text-foreground">{error ?? "Task not found"}</p>
        <Button className="mt-6" variant="outline" onClick={() => navigate("/browse")}>Back to browse</Button>
      </div>
    );
  }

  const Mode = workModeMeta[task.workMode]?.icon ?? MapPin;
  const other = task.isOwner ? task.acceptor : task.poster;

  return (
    <PageTransition>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <button
          onClick={() => navigate(-1)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>

        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-6">
            {/* Header */}
            <section className="card-interactive p-6">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <TagBadge tag={task.tag} />
                <StatusBadge status={task.status} />
                <UrgencyBadge urgency={task.urgency} />
                <span className="ml-auto text-xs text-muted-foreground">{timeAgo(task.createdAt)}</span>
              </div>

              <h1 className="font-display text-2xl font-bold text-foreground sm:text-3xl">{task.title}</h1>
              <p className="mt-3 whitespace-pre-wrap leading-relaxed text-muted-foreground">{task.description}</p>

              {task.skills.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {task.skills.map((skill) => (
                    <span key={skill} className="rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                      {skill}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-4">
                <Fact icon={IndianRupee} label="Budget" value={money(task.budget)} accent />
                <Fact icon={CalendarClock} label="Due" value={dateShort(task.dueDate)} />
                <Fact icon={Mode} label="Mode" value={workModeMeta[task.workMode]?.label ?? "In person"} />
                <Fact
                  icon={MapPin}
                  label="Location"
                  value={task.distanceLabel ?? task.location?.label ?? "Nearby"}
                />
              </div>

              <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {task.views} views</span>
                <span className="inline-flex items-center gap-1"><Users2 className="h-3.5 w-3.5" /> {task.applicationCount} applied</span>
                {task.location?.approximate && (
                  <span className="ml-auto text-[11px] italic">Location shown is approximate (±250 m)</span>
                )}
              </div>
            </section>

            {/*
              Somebody else got it.

              Shown only to a bystander — not the poster, not the person doing
              the work, both of whom have the status bar below instead. Without
              this the page looks identical to an open task with the apply
              button missing, and the reason is left to guesswork.
            */}
            {task.acceptorId && !task.isOwner && !task.isAcceptor && (
              <section className="rounded-2xl border border-border bg-surface-1/50 p-4">
                <p className="text-sm font-semibold text-foreground">
                  This task is already assigned to someone else.
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  The poster picked another applicant. Tasks near you are still open —
                  have a look at the feed.
                </p>
              </section>
            )}

            {/* The progress status bar */}
            {task.acceptorId && <StatusBarSection task={task} onChange={after} />}

            {/* Applications — poster's view */}
            {task.isOwner && task.status === "open" && (
              <ApplicationsSection task={task} onChange={after} />
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-4">
            {other && <PersonCard task={task} />}

            {!task.isOwner && task.status === "open" && (
              <ApplyCard task={task} onChange={after} />
            )}

            {task.isOwner && <PosterActions task={task} onChange={after} wallet={wallet.balance} />}

            {(task.isOwner || task.isAcceptor) && task.acceptorId && (
              <ReportCard task={task} onChange={after} />
            )}

            {task.status === "completed" && <ReviewCard task={task} />}

            {task.conversationId && (
              <Button asChild variant="outline" className="w-full">
                <Link to={`/messages/${task.conversationId}`}>
                  <MessageCircle className="h-4 w-4" /> Open conversation
                </Link>
              </Button>
            )}

            {task.isOwner && task.status === "open" && (
              <Button
                variant="ghost"
                className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={async () => {
                  if (!confirm("Delete this task? This can't be undone.")) return;
                  await api.tasks.remove(task.id);
                  toast.success("Task deleted");
                  refreshMyTasks();
                  navigate("/my-tasks");
                }}
              >
                <Trash2 className="h-4 w-4" /> Delete task
              </Button>
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

function Fact({
  icon: Icon, label, value, accent,
}: { icon: typeof MapPin; label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className={cn("mt-1 font-display font-bold", accent ? "text-lg text-gradient" : "text-foreground")}>
        {value}
      </p>
    </div>
  );
}

function PersonCard({ task }: { task: Task }) {
  const person = task.isOwner ? task.acceptor : task.poster;
  if (!person) return null;

  return (
    <div className="card-interactive p-5">
      <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {task.isOwner ? "Working on it" : "Posted by"}
      </p>
      <Link to={`/profile/${person.id}`} className="flex items-center gap-3">
        <Avatar user={person} size={48} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate font-semibold text-foreground">{person.name}</p>
            <VerifiedBadge verified={person.verified} />
          </div>
          <p className="truncate text-xs text-muted-foreground">{person.headline ?? `@${person.username}`}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <RatingStars value={person.rating} count={person.reviewCount} />
            <StrikeBadge strikes={person.strikes} />
          </div>
        </div>
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Applying                                                            */
/* ------------------------------------------------------------------ */

function ApplyCard({ task, onChange }: { task: Task; onChange: () => void }) {
  const { account } = useAuth();
  const [message, setMessage] = useState("");
  const [quote, setQuote] = useState("");
  const [busy, setBusy] = useState(false);

  if (task.viewerHasApplied) {
    return (
      <div className="rounded-2xl border border-success/30 bg-success/[0.07] p-5 text-center">
        <Check className="mx-auto mb-2 h-6 w-6 text-success" />
        <p className="font-semibold text-foreground">You've applied</p>
        <p className="mt-1 text-xs text-muted-foreground">
          You'll hear as soon as {task.poster?.name?.split(" ")[0] ?? "they"} decides.
        </p>
      </div>
    );
  }

  const approved = account?.verification?.status === "approved";

  return (
    <div className="card-interactive p-5">
      <p className="font-display font-bold text-foreground">Want this task?</p>

      {!approved ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Your acceptor details need admin approval before you can apply.
        </p>
      ) : (
        <>
          <Textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Why you're a good fit, and when you can start."
            className="mt-3 resize-none"
          />
          <div className="relative mt-3">
            <IndianRupee className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              inputMode="numeric"
              value={quote}
              onChange={(e) => setQuote(e.target.value.replace(/\D/g, ""))}
              placeholder={`Your quote (budget ${money(task.budget)})`}
              className="pl-9"
            />
          </div>
          <Button
            variant="gradient"
            className="mt-4 w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.tasks.apply(task.id, { message, quote: quote ? Number(quote) : undefined });
                toast.success("Application sent");
                onChange();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Couldn't apply.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Apply for this task
          </Button>
        </>
      )}
    </div>
  );
}

function ApplicationsSection({ task, onChange }: { task: Task; onChange: () => void }) {
  const applications = (task.applications ?? []).filter((a) => a.status === "pending");

  return (
    <section className="card-interactive p-6">
      <h2 className="font-display text-lg font-bold text-foreground">
        Applications ({applications.length})
      </h2>

      {applications.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nobody has applied yet. Approved people within 3 km see this task in their feed.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {applications.map((application) => (
            <li key={application.id} className="rounded-xl border border-border bg-surface-1/50 p-4">
              <div className="flex items-start gap-3">
                <Avatar user={application.user} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/profile/${application.userId}`} className="font-semibold text-foreground hover:text-primary">
                      {application.user?.name}
                    </Link>
                    <VerifiedBadge verified={!!application.user?.verified} />
                    <StrikeBadge strikes={application.user?.strikes ?? 0} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <RatingStars value={application.user?.rating ?? 5} count={application.user?.reviewCount} />
                    <span>{application.user?.completedTasks ?? 0} tasks done</span>
                    {application.user?.distanceLabel && (
                      <span className="inline-flex items-center gap-0.5 text-primary">
                        <MapPin className="h-3 w-3" /> {application.user.distanceLabel}
                      </span>
                    )}
                  </div>
                  {application.message && (
                    <p className="mt-2 text-sm text-muted-foreground">{application.message}</p>
                  )}
                  {application.quote != null && (
                    <p className="mt-2 text-sm">
                      Quoted <span className="font-display font-bold text-gradient">{money(application.quote)}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3 flex gap-2">
                <Button
                  size="sm"
                  variant="gradient"
                  onClick={async () => {
                    try {
                      await api.tasks.decide(task.id, application.id, "accept");
                      toast.success(`${application.user?.name} is on the task`);
                      onChange();
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Couldn't accept.");
                    }
                  }}
                >
                  <Check className="h-4 w-4" /> Hire
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await api.tasks.decide(task.id, application.id, "decline");
                    onChange();
                  }}
                >
                  Decline
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* The status bar                                                      */
/* ------------------------------------------------------------------ */

function StatusBarSection({ task, onChange }: { task: Task; onChange: (t?: Task) => void }) {
  const [editing, setEditing] = useState(!task.milestones.length && task.isOwner);

  return (
    <section className="card-interactive p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-foreground">Progress</h2>
          <p className="text-xs text-muted-foreground">
            {task.milestonesAgreed
              ? "Both sides agreed these steps."
              : task.milestones.length
                ? "Waiting for the acceptor to agree to these steps."
                : "The poster sets the steps and how long each one gets."}
          </p>
        </div>
        {task.isOwner && task.status !== "completed" && (
          <Button size="sm" variant="outline" onClick={() => setEditing((e) => !e)}>
            {editing ? "Cancel" : task.milestones.length ? "Edit steps" : "Set steps"}
          </Button>
        )}
      </div>

      {editing ? (
        <MilestoneEditor task={task} onDone={(t) => { setEditing(false); onChange(t); }} />
      ) : (
        <>
          <ProgressBar milestones={task.milestones} progress={task.progress} />

          {/* Lateness, surfaced rather than buried */}
          {task.lateCount > 0 && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/[0.07] px-3 py-2 text-sm">
              <Clock className="h-4 w-4 shrink-0 text-destructive" />
              <span className="text-foreground">
                {task.lateCount} deadline{task.lateCount === 1 ? "" : "s"} missed on this task.
                {task.canMarkNotApproved && " You can now mark steps as not approved."}
              </span>
            </div>
          )}

          <ol className="mt-5 space-y-3">
            {task.milestones.map((milestone, index) => (
              <MilestoneRow
                key={milestone.id}
                task={task}
                milestone={milestone}
                index={index}
                onChange={onChange}
              />
            ))}
          </ol>

          {/* The acceptor signing off on the structure */}
          {task.isAcceptor && task.milestones.length > 0 && !task.milestonesAgreed && (
            <div className="mt-5 rounded-xl border border-primary/25 bg-primary/[0.06] p-4">
              <p className="text-sm text-muted-foreground">
                Happy with these steps and timings? Agreeing starts the clock on each one.
                If something doesn't work, ask for a change on that step instead.
              </p>
              <Button
                variant="gradient"
                className="mt-3"
                onClick={async () => {
                  try {
                    const { task: next } = await api.tasks.agreeMilestones(task.id);
                    toast.success("Steps agreed — the clock is running");
                    onChange(next);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Couldn't agree.");
                  }
                }}
              >
                <Check className="h-4 w-4" /> Agree to these steps
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function MilestoneEditor({ task, onDone }: { task: Task; onDone: (t: Task) => void }) {
  const [rows, setRows] = useState(
    task.milestones.length
      ? task.milestones.map((m) => ({ id: m.id, title: m.title, description: m.description, durationHours: String(m.durationHours) }))
      : [{ id: "", title: "", description: "", durationHours: "24" }],
  );
  const [busy, setBusy] = useState(false);

  const update = (index: number, key: string, value: string) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, [key]: value } : r)));

  const valid = rows.every((r) => r.title.trim().length > 0) && rows.length > 0;

  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <div key={index} className="rounded-xl border border-border bg-surface-1/50 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-primary">Step {index + 1}</span>
            {rows.length > 1 && (
              <button
                onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                className="text-muted-foreground hover:text-destructive"
                aria-label={`Remove step ${index + 1}`}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Input
            value={row.title}
            onChange={(e) => update(index, "title", e.target.value)}
            placeholder="What happens in this step"
          />
          <Textarea
            rows={2}
            value={row.description}
            onChange={(e) => update(index, "description", e.target.value)}
            placeholder="Any detail, and what proof you expect (optional)"
            className="mt-2 resize-none"
          />
          <div className="mt-2 flex items-center gap-2">
            <Label className="shrink-0 text-xs text-muted-foreground">Time allowed</Label>
            <Input
              inputMode="numeric"
              value={row.durationHours}
              onChange={(e) => update(index, "durationHours", e.target.value.replace(/\D/g, ""))}
              className="w-24"
            />
            <span className="text-xs text-muted-foreground">hours</span>
          </div>
        </div>
      ))}

      <Button
        variant="outline"
        className="w-full"
        onClick={() => setRows((prev) => [...prev, { id: "", title: "", description: "", durationHours: "24" }])}
      >
        <Plus className="h-4 w-4" /> Add a step
      </Button>

      <Button
        variant="gradient"
        className="w-full"
        disabled={!valid || busy}
        onClick={async () => {
          setBusy(true);
          try {
            const { task: next } = await api.tasks.setMilestones(
              task.id,
              rows.map((r) => ({
                id: r.id || undefined,
                title: r.title.trim(),
                description: r.description.trim(),
                durationHours: Number(r.durationHours) || 24,
              })),
            );
            toast.success("Steps saved — the acceptor can now agree to them");
            onDone(next);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Couldn't save steps.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        Save progress steps
      </Button>
    </div>
  );
}

function MilestoneRow({
  task, milestone, index, onChange,
}: { task: Task; milestone: Milestone; index: number; onChange: (t?: Task) => void }) {
  const meta = milestoneMeta[milestone.status];
  const Icon = meta.icon;
  const latest = milestone.proofs?.[milestone.proofs.length - 1];

  return (
    <li
      className={cn(
        "rounded-xl border p-4 transition-colors",
        milestone.overdue && milestone.status !== "approved"
          ? "border-destructive/40 bg-destructive/[0.05]"
          : "border-border bg-surface-1/50",
      )}
    >
      <div className="flex flex-wrap items-start gap-3">
        <span className={cn("mt-0.5 shrink-0", meta.cls)}>
          <Icon className={cn("h-5 w-5", milestone.status === "submitted" && "animate-spin")} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">
            <span className="mr-2 text-xs text-muted-foreground">{index + 1}.</span>
            {milestone.title}
          </p>
          {milestone.description && (
            <p className="mt-1 text-sm text-muted-foreground">{milestone.description}</p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
            <span className={cn("font-semibold", meta.cls)}>{meta.label}</span>
            <span className={cn("inline-flex items-center gap-1", milestone.overdue ? "font-semibold text-destructive" : "text-muted-foreground")}>
              <Clock className="h-3 w-3" /> {deadlineLabel(milestone)}
            </span>
            <span className="text-muted-foreground">{milestone.durationHours}h allowed</span>
          </div>

          {milestone.rejectionNote && (
            <p className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
              Not approved: {milestone.rejectionNote}
            </p>
          )}

          {milestone.amendRequest && (
            <p className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
              Change requested: {milestone.amendRequest.note}
              {milestone.amendRequest.suggestedHours ? ` (asked for ${milestone.amendRequest.suggestedHours}h)` : ""}
            </p>
          )}

          {/* Whatever was handed in last */}
          {latest && (
            <div className="mt-3 rounded-lg border border-border bg-background/50 p-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Submitted {timeAgo(latest.submittedAt)}{latest.late && " — after the deadline"}
              </p>
              {latest.note && <p className="mt-1 text-sm text-foreground">{latest.note}</p>}
              {latest.meetingLink && (
                <a
                  href={latest.meetingLink}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <Video className="h-3 w-3" /> Meeting link
                </a>
              )}
              {latest.files?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {latest.files.map((file) => (
                    <a
                      key={file.id}
                      href={assetUrl(file.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="group relative block overflow-hidden rounded-lg border border-border"
                    >
                      {file.kind === "image" ? (
                        <img src={assetUrl(file.url)} alt={file.name} className="h-20 w-20 object-cover" />
                      ) : (
                        <span className="flex h-20 w-20 flex-col items-center justify-center gap-1 bg-surface-2 text-muted-foreground">
                          {file.kind === "video" ? <FileVideo className="h-6 w-6" /> : <Paperclip className="h-6 w-6" />}
                          <span className="px-1 text-[9px] leading-none">{file.kind}</span>
                        </span>
                      )}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="mt-3 flex flex-wrap gap-2">
        {task.isAcceptor && milestone.status !== "approved" && task.milestonesAgreed && (
          <>
            <SubmitProofDialog task={task} milestone={milestone} onChange={onChange} />
            <AmendDialog task={task} milestone={milestone} onChange={onChange} />
          </>
        )}

        {task.isOwner && milestone.status === "submitted" && (
          <>
            <Button
              size="sm"
              variant="gradient"
              onClick={async () => {
                try {
                  const { task: next } = await api.tasks.approveMilestone(task.id, milestone.id);
                  toast.success("Step approved");
                  onChange(next);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Couldn't approve.");
                }
              }}
            >
              <Check className="h-4 w-4" /> Approve
            </Button>
            <RejectDialog task={task} milestone={milestone} onChange={onChange} />
          </>
        )}
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Proof, amendments, rejections                                       */
/* ------------------------------------------------------------------ */

function SubmitProofDialog({
  task, milestone, onChange,
}: { task: Task; milestone: Milestone; onChange: (t?: Task) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!note.trim() && !meetingLink.trim() && !files.length) {
      toast.error("Attach a photo, video, meeting link or note.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("note", note);
      form.set("meetingLink", meetingLink);
      for (const file of files) form.append("proof", file);

      const { task: next } = await api.tasks.submitProof(task.id, milestone.id, form);
      toast.success("Progress submitted for approval");
      setOpen(false);
      setNote(""); setMeetingLink(""); setFiles([]);
      onChange(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't submit.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="gradient">
          <Upload className="h-4 w-4" />
          {milestone.status === "submitted" ? "Resubmit" : "Submit progress"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Submit "{milestone.title}"</DialogTitle>
          <DialogDescription>
            Show what you've done — a photo, a video, a meeting link, or a note.
            The poster reviews it and approves this step.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="proof-note">What you did</Label>
            <Textarea
              id="proof-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Replaced the pipe and tested it for leaks."
              className="mt-1.5 resize-none"
            />
          </div>

          <div>
            <Label htmlFor="meeting">Meeting link (optional)</Label>
            <Input
              id="meeting"
              value={meetingLink}
              onChange={(e) => setMeetingLink(e.target.value)}
              placeholder="https://meet.google.com/…"
              className="mt-1.5"
            />
          </div>

          <div>
            <Label>Photos or video</Label>
            <label className="mt-1.5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-surface-1/50 px-4 py-6 text-center transition-colors hover:border-primary/40">
              <Upload className="mb-2 h-5 w-5 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">Add photos or a video</span>
              <span className="mt-0.5 text-xs text-muted-foreground">Up to 5 files, 60 MB each</span>
              <input
                type="file"
                multiple
                accept="image/*,video/*"
                capture="environment"
                className="hidden"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))}
              />
            </label>

            {files.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {files.map((file, index) => (
                  <li key={index} className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                    {file.type.startsWith("video") ? <FileVideo className="h-4 w-4 shrink-0 text-primary" /> : <FileImage className="h-4 w-4 shrink-0 text-primary" />}
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    <button onClick={() => setFiles((f) => f.filter((_, i) => i !== index))} aria-label={`Remove ${file.name}`}>
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="gradient" onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AmendDialog({
  task, milestone, onChange,
}: { task: Task; milestone: Milestone; onChange: (t?: Task) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [hours, setHours] = useState("");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">Ask for a change</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask to amplify "{milestone.title}"</DialogTitle>
          <DialogDescription>
            If the step or its timing doesn't work, say so here. The poster can
            then adjust it before you start.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="The part has to be ordered, so this needs longer."
            className="resize-none"
          />
          <div>
            <Label htmlFor="hours">Time you'd need (hours)</Label>
            <Input
              id="hours"
              inputMode="numeric"
              value={hours}
              onChange={(e) => setHours(e.target.value.replace(/\D/g, ""))}
              placeholder="48"
              className="mt-1.5 w-32"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant="gradient"
            disabled={!note.trim()}
            onClick={async () => {
              try {
                const { task: next } = await api.tasks.requestAmend(task.id, milestone.id, {
                  note, suggestedHours: hours ? Number(hours) : undefined,
                });
                toast.success("Change requested");
                setOpen(false);
                onChange(next);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Couldn't send that.");
              }
            }}
          >
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({
  task, milestone, onChange,
}: { task: Task; milestone: Milestone; onChange: (t?: Task) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10">
          <ThumbsDown className="h-4 w-4" /> Not approved
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark "{milestone.title}" as not approved</DialogTitle>
          <DialogDescription>
            Say what's missing so they know what to fix. They can resubmit this step.
          </DialogDescription>
        </DialogHeader>

        <Textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="The photo doesn't show the joint — send a clearer one."
          className="resize-none"
        />

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant="destructive"
            onClick={async () => {
              try {
                const { task: next } = await api.tasks.rejectMilestone(task.id, milestone.id, note);
                setOpen(false);
                onChange(next);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Couldn't do that.");
              }
            }}
          >
            Mark not approved
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Poster money actions                                                */
/* ------------------------------------------------------------------ */

function PosterActions({
  task, onChange, wallet,
}: { task: Task; onChange: () => void; wallet: number }) {
  const [busy, setBusy] = useState(false);
  if (!task.acceptorId) return null;

  const allApproved = task.milestones.length > 0 && task.milestones.every((m) => m.status === "approved");

  return (
    <div className="card-interactive space-y-3 p-5">
      <p className="font-display font-bold text-foreground">Payment</p>

      {!task.escrow.funded ? (
        <>
          <p className="text-sm text-muted-foreground">
            Put {money(task.budget)} into escrow so they know the money is there.
            It only moves to them once you approve every step.
          </p>
          <p className="text-xs text-muted-foreground">Your balance: {money(wallet)}</p>
          <Button
            variant="gradient"
            className="w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.tasks.fundEscrow(task.id);
                toast.success("Held in escrow");
                onChange();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Couldn't fund escrow.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <IndianRupee className="h-4 w-4" /> Hold {money(task.budget)} in escrow
          </Button>
        </>
      ) : task.escrow.releasedAt ? (
        <p className="flex items-center gap-2 text-sm text-success">
          <Check className="h-4 w-4" /> Paid {money(task.escrow.amount)} to {task.acceptor?.name}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            <span className="font-display font-bold text-gradient">{money(task.escrow.amount)}</span> is
            held in escrow.
            {!allApproved && " Approve every step to release it."}
          </p>
          <Button
            variant="gradient"
            className="w-full"
            disabled={!allApproved || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.tasks.releaseEscrow(task.id);
                toast.success("Payment released");
                onChange();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Couldn't release payment.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check className="h-4 w-4" /> Release payment
          </Button>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TOO LATE and SCAM / FRAUD                                           */
/* ------------------------------------------------------------------ */

function ReportCard({ task, onChange }: { task: Task; onChange: () => void }) {
  const [kind, setKind] = useState<"too_late" | "scam" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!kind) return;
    setBusy(true);
    try {
      const { effect } = await api.tasks.report(task.id, kind, reason);
      toast.success(
        kind === "too_late"
          ? "Reported. Their rating takes a hit; three of these becomes a strike."
          : "Reported to the admin for review.",
      );
      setKind(null); setReason("");
      onChange();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't file that report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card-interactive space-y-3 p-5">
      <p className="font-display font-bold text-foreground">Something wrong?</p>

      <Dialog open={kind === "too_late"} onOpenChange={(o) => setKind(o ? "too_late" : null)}>
        <DialogTrigger asChild>
          <Button
            variant="outline"
            className="w-full justify-start border-warning/40 text-warning hover:bg-warning/10"
            disabled={!task.canReportLate}
          >
            <Clock className="h-4 w-4" /> Report too late
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report for being too late</DialogTitle>
            <DialogDescription>
              This dents their rating right away. Three lateness reports become a
              strike, and three strikes ban the account.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="What was late, and by how long."
            className="resize-none"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setKind(null)}>Cancel</Button>
            <Button variant="default" onClick={submit} disabled={busy}>File report</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!task.canReportLate && (
        <p className="text-xs text-muted-foreground">
          Nothing is overdue yet — this unlocks the moment a step passes its deadline.
        </p>
      )}

      <Dialog open={kind === "scam"} onOpenChange={(o) => setKind(o ? "scam" : null)}>
        <DialogTrigger asChild>
          <Button variant="outline" className="w-full justify-start border-destructive/40 text-destructive hover:bg-destructive/10">
            <ShieldAlert className="h-4 w-4" /> Report scam or fraud
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report scam or fraud</DialogTitle>
            <DialogDescription>
              This goes to the admin, who decides. If upheld it's a strike and a
              fine that grows with each one — three strikes ends the account.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="What happened. Be specific — the admin reads this."
            className="resize-none"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setKind(null)}>Cancel</Button>
            <Button variant="destructive" onClick={submit} disabled={busy || reason.trim().length < 10}>
              <AlertTriangle className="h-4 w-4" /> Report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reviews                                                             */
/* ------------------------------------------------------------------ */

function ReviewCard({ task }: { task: Task }) {
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState("");
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div className="rounded-2xl border border-success/30 bg-success/[0.07] p-5 text-center text-sm text-success">
        Thanks — your review is in.
      </div>
    );
  }

  return (
    <div className="card-interactive space-y-3 p-5">
      <p className="font-display font-bold text-foreground">Leave a review</p>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} onClick={() => setStars(n)} aria-label={`${n} stars`}>
            <Star className={cn("h-6 w-6 transition-colors", n <= stars ? "fill-warning text-warning" : "text-muted-foreground")} />
          </button>
        ))}
      </div>
      <Textarea
        rows={3}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="How did it go?"
        className="resize-none"
      />
      <Button
        variant="gradient"
        className="w-full"
        onClick={async () => {
          try {
            await api.tasks.review(task.id, stars, comment);
            toast.success("Review posted");
            setDone(true);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Couldn't post that.");
          }
        }}
      >
        Post review
      </Button>
    </div>
  );
}
