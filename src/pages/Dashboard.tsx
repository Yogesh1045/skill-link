import { Link } from "react-router-dom";
import {
  Briefcase, Users2, MessageSquare, Eye, Plus, ArrowRight, MapPin, Radar,
  Wallet as WalletIcon, ShieldCheck, Loader2,
} from "lucide-react";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { PageTransition, Stagger, Reveal } from "@/components/motion";
import {
  PageHeader, StatCard, TaskCard, EmptyState, SectionHeading, LocationPrompt,
  Avatar, RatingStars, VerifiedBadge, ProgressBar, StatusBadge, money, timeAgo,
} from "@/components/common";
import { useState } from "react";
import { toast } from "sonner";

/**
 * The home screen. Everything here is live: the numbers, the feed and the
 * progress bars all move as other people on the network act.
 */
export default function Dashboard() {
  const {
    feed, myTasks, assignedTasks, notifications, nearbyPeople, wallet,
    stats, loading, needsLocation, radiusKm, refreshAll,
  } = useApp();
  const { account, shareLocation } = useAuth();
  const [locating, setLocating] = useState(false);

  const activeWork = [...myTasks, ...assignedTasks].filter((t) =>
    ["assigned", "in_progress", "awaiting_payment"].includes(t.status),
  );

  const enableLocation = async () => {
    setLocating(true);
    const ok = await shareLocation();
    setLocating(false);
    if (ok) { toast.success(`Showing work within ${radiusKm} km`); refreshAll(); }
    else toast.error("Couldn't get your location.");
  };

  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow={`Within ${radiusKm} km of you`}
          title={`Hello, ${account?.name?.split(" ")[0] ?? "there"}`}
          subtitle="Everything happening around you right now — posted, accepted and in progress."
          actions={
            <Button asChild variant="gradient" size="lg">
              <Link to="/create-task">
                <Plus className="h-4 w-4" /> Post a task
              </Link>
            </Button>
          }
        />

        {/* Stats */}
        <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Reveal><StatCard label="Active tasks" value={stats.activeTasks} icon={Briefcase} to="/my-tasks" /></Reveal>
          <Reveal><StatCard label="Applications" value={stats.applications} icon={Users2} hue="var(--violet)" to="/my-tasks" /></Reveal>
          <Reveal><StatCard label="Unread messages" value={stats.unreadMessages} icon={MessageSquare} hue="var(--success)" to="/messages" /></Reveal>
          <Reveal><StatCard label="Wallet balance" value={wallet.balance} icon={WalletIcon} hue="var(--warning)" to="/wallet" /></Reveal>
        </Stagger>

        {/* Fines are the one thing worth interrupting for. */}
        {wallet.finesOwed > 0 && (
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/30 bg-destructive/[0.07] px-4 py-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-destructive" />
            <p className="text-sm text-foreground">
              You have <span className="font-bold text-destructive">{money(wallet.finesOwed)}</span> in
              outstanding fines from strikes on your account.
            </p>
            <Button asChild size="sm" variant="outline" className="ml-auto border-destructive/40 text-destructive hover:bg-destructive/10">
              <Link to="/wallet">Clear it</Link>
            </Button>
          </div>
        )}

        {/* Work in flight — the status bars the blueprint centres on */}
        {activeWork.length > 0 && (
          <section className="mt-10">
            <SectionHeading
              title="Work in progress"
              action={<Button asChild variant="ghost" size="sm"><Link to="/my-tasks">All tasks <ArrowRight className="h-4 w-4" /></Link></Button>}
            />
            <div className="grid gap-4 lg:grid-cols-2">
              {activeWork.slice(0, 4).map((task) => (
                <Link key={task.id} to={`/task/${task.id}`} className="card-interactive block p-5">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-display text-base font-bold text-foreground">{task.title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {task.isOwner ? `You hired ${task.acceptor?.name ?? "someone"}` : `Posted by ${task.poster?.name}`}
                      </p>
                    </div>
                    <StatusBadge status={task.status} />
                  </div>
                  <ProgressBar milestones={task.milestones} progress={task.progress} />
                  {task.overdueCount > 0 && (
                    <p className="mt-3 text-xs font-semibold text-destructive">
                      {task.overdueCount} step{task.overdueCount === 1 ? " is" : "s are"} overdue
                    </p>
                  )}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* The neighbourhood feed */}
        <section className="mt-10">
          <SectionHeading
            title={`Tasks near you`}
            action={<Button asChild variant="ghost" size="sm"><Link to="/browse">Browse all <ArrowRight className="h-4 w-4" /></Link></Button>}
          />

          {needsLocation ? (
            <LocationPrompt />
          ) : loading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : feed.length === 0 ? (
            <EmptyState
              icon={Radar}
              title="Nothing posted nearby yet"
              description={`No open tasks within ${radiusKm} km right now. Post one, or check back — new tasks appear here the moment someone nearby posts them.`}
              action={<Button asChild variant="gradient"><Link to="/create-task"><Plus className="h-4 w-4" /> Post a task</Link></Button>}
            />
          ) : (
            <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {feed.slice(0, 6).map((task) => (
                <Reveal key={task.id}><TaskCard task={task} /></Reveal>
              ))}
            </Stagger>
          )}
        </section>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {/* People nearby */}
          <section className="lg:col-span-2">
            <SectionHeading
              title="Verified people around you"
              action={<Button asChild variant="ghost" size="sm"><Link to="/freelancers">See all <ArrowRight className="h-4 w-4" /></Link></Button>}
            />
            {nearbyPeople.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-surface-1/40 px-5 py-10 text-center text-sm text-muted-foreground">
                Nobody approved nearby yet. Anyone who signs up within {radiusKm} km and clears
                admin approval shows up here.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {nearbyPeople.slice(0, 4).map((person) => (
                  <Link key={person.id} to={`/profile/${person.id}`} className="card-interactive flex items-center gap-3 p-4">
                    <Avatar user={person} size={44} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-semibold text-foreground">{person.name}</p>
                        <VerifiedBadge verified={person.verified} />
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {person.headline ?? person.skills.slice(0, 2).join(", ")}
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <RatingStars value={person.rating} count={person.reviewCount} />
                        <span className="inline-flex items-center gap-0.5 text-xs text-primary">
                          <MapPin className="h-3 w-3" /> {person.distanceLabel}
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Activity */}
          <section>
            <SectionHeading title="Recent activity" />
            <div className="card-interactive divide-y divide-border p-0">
              {notifications.length === 0 && (
                <p className="px-5 py-10 text-center text-sm text-muted-foreground">Nothing yet.</p>
              )}
              {notifications.slice(0, 7).map((n) => (
                <div key={n.id} className="px-5 py-3.5">
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{n.body}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground/70">{timeAgo(n.createdAt)}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </PageTransition>
  );
}
