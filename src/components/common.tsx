import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { formatDistanceToNow, format } from "date-fns";
import {
  Eye, Users2, MapPin, CalendarClock, Wifi, Users as UsersIcon, Building2,
  Star, BadgeCheck, ShieldAlert, AlertTriangle, CheckCircle2, Clock3, Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { HoverLift, spring } from "@/components/motion";
import { assetUrl } from "@/lib/config";
import { useAuth } from "@/auth/AuthStore";
import { useApp } from "@/store/AppStore";
import type {
  Task, TaskTag, TaskStatus, WorkMode, Urgency, Milestone, PublicUser,
} from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export const timeAgo = (date: string | Date) =>
  formatDistanceToNow(new Date(date), { addSuffix: true });

export const dateShort = (date: string | Date) => format(new Date(date), "d MMM yyyy");

/** Everything in the app is priced in rupees. */
export const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** "in 3 hours" / "4 hours late" for a milestone deadline. */
export function deadlineLabel(milestone: Pick<Milestone, "dueAt" | "overdue">) {
  if (!milestone.dueAt) return "No deadline";
  const label = formatDistanceToNow(new Date(milestone.dueAt), { addSuffix: false });
  return milestone.overdue ? `${label} late` : `${label} left`;
}

/* ------------------------------------------------------------------ */
/* Tag / status theming                                                */
/* ------------------------------------------------------------------ */

export const tagVar: Record<TaskTag, string> = {
  Technical: "var(--cat-technical)",
  Creative: "var(--cat-creative)",
  Manual: "var(--cat-manual)",
  Tutoring: "var(--cat-tutoring)",
  Consultation: "var(--cat-consultation)",
  Delivery: "var(--cat-delivery)",
  Household: "var(--cat-household)",
  Other: "var(--cat-other)",
};

export function TagBadge({ tag }: { tag: TaskTag }) {
  const h = tagVar[tag] ?? tagVar.Other;
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ color: `hsl(${h})`, background: `hsl(${h} / 0.12)`, border: `1px solid hsl(${h} / 0.3)` }}
    >
      {tag}
    </span>
  );
}

const statusStyle: Record<TaskStatus, { label: string; cls: string }> = {
  open: { label: "Open", cls: "text-success bg-success/12 border-success/30" },
  assigned: { label: "Assigned", cls: "text-violet bg-violet/12 border-violet/30" },
  in_progress: { label: "In Progress", cls: "text-primary bg-primary/12 border-primary/30" },
  awaiting_payment: { label: "Awaiting Payment", cls: "text-warning bg-warning/12 border-warning/30" },
  completed: { label: "Completed", cls: "text-muted-foreground bg-muted/50 border-border" },
  cancelled: { label: "Cancelled", cls: "text-destructive bg-destructive/12 border-destructive/30" },
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  const s = statusStyle[status] ?? statusStyle.open;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold", s.cls)}>
      {status === "open" && <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse-glow" />}
      {s.label}
    </span>
  );
}

const urgencyStyle: Record<Urgency, string> = {
  flexible: "text-muted-foreground bg-muted/40 border-border",
  soon: "text-warning bg-warning/12 border-warning/30",
  urgent: "text-destructive bg-destructive/12 border-destructive/30",
};

export function UrgencyBadge({ urgency }: { urgency: Urgency }) {
  if (urgency === "flexible") return null;
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide", urgencyStyle[urgency])}>
      {urgency}
    </span>
  );
}

export const workModeMeta: Record<WorkMode, { label: string; icon: typeof Wifi }> = {
  online: { label: "Online", icon: Wifi },
  in_person: { label: "In-Person", icon: Building2 },
  hybrid: { label: "Hybrid", icon: UsersIcon },
};

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

export function Avatar({
  user, size = 40, className,
}: {
  user: Pick<PublicUser, "initials" | "avatarUrl" | "name"> | null | undefined;
  size?: number;
  className?: string;
}) {
  const url = assetUrl(user?.avatarUrl);
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-brand font-bold text-primary-foreground",
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {url ? (
        <img src={url} alt={user?.name ?? ""} className="h-full w-full object-cover" />
      ) : (
        user?.initials ?? "??"
      )}
    </div>
  );
}

export function RatingStars({ value, count, size = 14 }: { value: number; count?: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Star className="fill-warning text-warning" style={{ width: size, height: size }} />
      <span className="font-semibold text-foreground">{value.toFixed(1)}</span>
      {count != null && <span>({count})</span>}
    </span>
  );
}

/** Admin-approved acceptors carry this; nothing else grants it. */
export function VerifiedBadge({ verified }: { verified: boolean }) {
  if (!verified) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/12 px-2 py-0.5 text-[11px] font-semibold text-success">
      <BadgeCheck className="h-3 w-3" /> Verified
    </span>
  );
}

export function StrikeBadge({ strikes }: { strikes: number }) {
  if (!strikes) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/12 px-2 py-0.5 text-[11px] font-bold text-destructive">
      <ShieldAlert className="h-3 w-3" /> {strikes} strike{strikes === 1 ? "" : "s"}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Progress status bar                                                 */
/* ------------------------------------------------------------------ */

export const milestoneMeta: Record<
  Milestone["status"],
  { label: string; icon: typeof Clock3; cls: string; bar: string }
> = {
  pending: { label: "Not started", icon: Clock3, cls: "text-muted-foreground", bar: "bg-surface-3" },
  submitted: { label: "Awaiting approval", icon: Loader2, cls: "text-warning", bar: "bg-warning" },
  approved: { label: "Approved", icon: CheckCircle2, cls: "text-success", bar: "bg-success" },
  rejected: { label: "Not approved", icon: AlertTriangle, cls: "text-destructive", bar: "bg-destructive" },
};

/**
 * The status bar itself: one segment per agreed step, filling in as the poster
 * approves each one. Overdue segments are striped so lateness is visible at a
 * glance rather than buried in a date.
 */
export function ProgressBar({ milestones, progress }: { milestones: Milestone[]; progress: number }) {
  if (!milestones.length) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface-1/40 px-4 py-3 text-sm text-muted-foreground">
        No progress steps agreed yet.
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-muted-foreground">
          {milestones.filter((m) => m.status === "approved").length} of {milestones.length} steps approved
        </span>
        <span className="font-display font-bold text-gradient">{progress}%</span>
      </div>
      <div className="flex gap-1">
        {milestones.map((m) => (
          <div key={m.id} className="group relative h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2">
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: m.status === "approved" ? 1 : m.status === "submitted" ? 0.6 : m.status === "rejected" ? 0.3 : 0 }}
              transition={spring}
              style={{ transformOrigin: "left" }}
              className={cn("h-full w-full rounded-full", milestoneMeta[m.status].bar)}
            />
            {m.overdue && m.status !== "approved" && (
              <span className="pointer-events-none absolute inset-0 rounded-full bg-destructive/30 mix-blend-screen" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Animated counter                                                    */
/* ------------------------------------------------------------------ */

export function CountUp({ value, duration = 900, className }: { value: number; duration?: number; className?: string }) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    const to = value;
    if (from === to) return;

    const snap = () => { fromRef.current = to; setDisplay(to); };

    // Skip the tween when motion is unwanted, or when the tab is hidden —
    // rAF is paused in background tabs and the number would stay frozen.
    if (document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      snap();
      return;
    }

    let raf = 0;
    const start = performance.now();
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);

    const tick = (nowMs: number) => {
      const t = Math.min((nowMs - start) / duration, 1);
      setDisplay(Math.round(from + (to - from) * ease(t)));
      if (t < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = to;
    };

    raf = requestAnimationFrame(tick);
    const fallback = window.setTimeout(snap, duration + 250);

    return () => { cancelAnimationFrame(raf); clearTimeout(fallback); };
  }, [value, duration]);

  return <span className={className}>{display.toLocaleString()}</span>;
}

/* ------------------------------------------------------------------ */
/* Page header                                                         */
/* ------------------------------------------------------------------ */

export function PageHeader({
  eyebrow, title, subtitle, actions,
}: { eyebrow?: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <motion.p
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary"
          >
            {eyebrow}
          </motion.p>
        )}
        <motion.h1
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="font-display text-3xl font-bold text-foreground sm:text-4xl"
        >
          {title}
        </motion.h1>
        {subtitle && (
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="mt-2 max-w-2xl text-muted-foreground"
          >
            {subtitle}
          </motion.p>
        )}
      </div>
      {actions && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.15 }}
          className="flex shrink-0 gap-3"
        >
          {actions}
        </motion.div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Stat card                                                           */
/* ------------------------------------------------------------------ */

export function StatCard({
  label, value, delta, icon: Icon, hue = "var(--primary)", to,
}: {
  label: string; value: number; delta?: string;
  icon: typeof Eye; hue?: string; to?: string;
}) {
  const body = (
    <HoverLift className="group h-full">
      <div className="card-interactive h-full p-5">
        <div
          className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-30 blur-2xl transition-opacity duration-300 group-hover:opacity-60"
          style={{ background: `hsl(${hue})` }}
        />
        <div className="relative flex items-start justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{label}</p>
            <p className="mt-2 font-display text-3xl font-bold text-foreground">
              <CountUp value={value} />
            </p>
            {delta && <p className="mt-1 text-xs font-medium" style={{ color: `hsl(${hue})` }}>{delta}</p>}
          </div>
          <div
            className="rounded-xl p-2.5 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6"
            style={{ background: `hsl(${hue} / 0.14)`, color: `hsl(${hue})` }}
          >
            <Icon className="h-5 w-5" />
          </div>
        </div>
      </div>
    </HoverLift>
  );

  return to ? <Link to={to} className="block h-full">{body}</Link> : body;
}

/* ------------------------------------------------------------------ */
/* Task card                                                           */
/* ------------------------------------------------------------------ */

export function TaskCard({ task, footer }: { task: Task; footer?: ReactNode }) {
  const Mode = workModeMeta[task.workMode]?.icon ?? Building2;

  return (
    <HoverLift className="h-full">
      <div className="card-interactive group flex h-full flex-col p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <TagBadge tag={task.tag} />
          <UrgencyBadge urgency={task.urgency} />
          <span className="ml-auto text-xs text-muted-foreground">{timeAgo(task.createdAt)}</span>
        </div>

        <Link to={`/task/${task.id}`} className="group/title">
          <h3 className="font-display text-lg font-bold leading-snug text-foreground transition-colors group-hover/title:text-primary">
            {task.title}
          </h3>
        </Link>

        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{task.description}</p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {task.skills.slice(0, 3).map((s) => (
            <span key={s} className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {s}
            </span>
          ))}
          {task.skills.length > 3 && (
            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              +{task.skills.length - 3}
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Mode className="h-3.5 w-3.5" />
            {workModeMeta[task.workMode]?.label ?? "In-Person"}
          </span>
          {/* Never an address — the server only ever sends a blurred point. */}
          <span className="inline-flex items-center gap-1 text-primary">
            <MapPin className="h-3.5 w-3.5" />
            {task.distanceLabel ?? task.location?.label ?? "Nearby"}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5" />
            due {dateShort(task.dueDate)}
          </span>
        </div>

        <div className="mt-auto flex items-center justify-between border-t border-border pt-4">
          <span className="font-display text-lg font-bold text-gradient">{money(task.budget)}</span>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Users2 className="h-3.5 w-3.5" />
              {task.applicationCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3.5 w-3.5" />
              {task.views}
            </span>
          </div>
        </div>

        {footer && <div className="mt-4">{footer}</div>}
      </div>
    </HoverLift>
  );
}

/* ------------------------------------------------------------------ */
/* Empty state                                                         */
/* ------------------------------------------------------------------ */

export function EmptyState({
  icon: Icon, title, description, action,
}: { icon: typeof Eye; title: string; description: string; action?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={spring}
      className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-1/40 px-6 py-16 text-center"
    >
      <div className="mb-4 rounded-2xl bg-primary/10 p-4 text-primary animate-float">
        <Icon className="h-8 w-8" />
      </div>
      <h3 className="font-display text-lg font-bold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Section heading                                                     */
/* ------------------------------------------------------------------ */

export function SectionHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 className="font-display text-xl font-bold text-foreground">{title}</h2>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Location gate                                                       */
/* ------------------------------------------------------------------ */

/**
 * Nothing hyper-local works without a fix, so this is the one blocking prompt
 * in the app. It also states plainly what gets shared, because the answer
 * ("a blurred point, never your address") is the reassuring one.
 *
 * The manual entry underneath is not a nicety: browsers refuse to hand out GPS
 * over plain HTTP on anything but localhost, so a second laptop or a phone
 * opening this over the LAN address gets no permission prompt at all. Typing
 * coordinates keeps that case working.
 */
export function LocationPrompt() {
  const { shareLocation, setManualLocation, geolocationBlocked } = useAuth();
  const { refreshAll } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(
    geolocationBlocked
      ? "This address isn't a secure origin, so your browser won't share GPS. Set your location manually below, or open the app on this laptop at localhost."
      : null,
  );
  const [manual, setManual] = useState(geolocationBlocked);
  const [coords, setCoords] = useState({ lat: "", lng: "", label: "" });

  const attempt = async () => {
    setBusy(true);
    const result = await shareLocation();
    setBusy(false);
    if (!result.ok) {
      setProblem(result.message);
      setManual(true);
      return;
    }
    toast.success("Location on — showing work within 3 km");
    refreshAll();
  };

  const saveManual = async () => {
    const lat = Number(coords.lat);
    const lng = Number(coords.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      toast.error("Enter a valid latitude and longitude.");
      return;
    }
    setBusy(true);
    const ok = await setManualLocation({ lat, lng, label: coords.label.trim() || undefined });
    setBusy(false);
    if (ok) { toast.success("Location set"); refreshAll(); }
    else toast.error("Couldn't save that location.");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center rounded-2xl border border-primary/25 bg-primary/[0.06] px-6 py-10 text-center"
    >
      <div className="mb-4 rounded-2xl bg-primary/12 p-4 text-primary animate-pulse-ring">
        <MapPin className="h-8 w-8" />
      </div>
      <h3 className="font-display text-xl font-bold text-foreground">Turn on your location</h3>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        SKILL LINK only shows work within <span className="font-semibold text-primary">3 km</span> of
        where you are. Others see an approximate area, never your exact address.
      </p>

      {!geolocationBlocked && (
        <button
          onClick={attempt}
          disabled={busy}
          className="btn-sheen mt-6 rounded-xl bg-gradient-brand px-6 py-3 font-semibold text-primary-foreground shadow-glow transition-shadow hover:shadow-glow-lg disabled:opacity-60"
        >
          {busy ? "Getting your location…" : "Use my current location"}
        </button>
      )}

      {problem && (
        <p className="mt-4 max-w-md rounded-xl border border-warning/30 bg-warning/[0.08] px-4 py-2.5 text-left text-sm text-muted-foreground">
          {problem}
        </p>
      )}

      {!manual ? (
        <button
          onClick={() => setManual(true)}
          className="mt-4 text-sm font-semibold text-primary hover:underline"
        >
          Set it manually instead
        </button>
      ) : (
        <div className="mt-6 w-full max-w-md text-left">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Set your location manually
          </p>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={coords.lat}
              onChange={(e) => setCoords((c) => ({ ...c, lat: e.target.value }))}
              placeholder="Latitude — 13.0827"
              inputMode="decimal"
              className="rounded-xl border border-border bg-surface-1 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/50"
            />
            <input
              value={coords.lng}
              onChange={(e) => setCoords((c) => ({ ...c, lng: e.target.value }))}
              placeholder="Longitude — 80.2707"
              inputMode="decimal"
              className="rounded-xl border border-border bg-surface-1 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/50"
            />
          </div>
          <input
            value={coords.label}
            onChange={(e) => setCoords((c) => ({ ...c, label: e.target.value }))}
            placeholder="Area name (optional)"
            className="mt-2 w-full rounded-xl border border-border bg-surface-1 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/50"
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Open Google Maps, long-press where you are, and copy the two numbers it shows.
          </p>
          <button
            onClick={saveManual}
            disabled={busy}
            className="btn-sheen mt-3 w-full rounded-xl bg-gradient-brand px-6 py-3 font-semibold text-primary-foreground shadow-glow disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save location"}
          </button>
        </div>
      )}
    </motion.div>
  );
}
