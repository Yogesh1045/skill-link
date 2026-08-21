import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft, MapPin, MessageCircle, Loader2, Linkedin, Instagram, Facebook,
  Globe, FileCheck2, BadgeCheck, Star, Briefcase, ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { assetUrl } from "@/lib/config";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { PageTransition } from "@/components/motion";
import {
  Avatar, RatingStars, VerifiedBadge, StrikeBadge, TagBadge, money, dateShort, timeAgo,
} from "@/components/common";
import type { PublicUser, Review } from "@/lib/types";

/**
 * "he has to have a specialized page for himself that should have his past
 * tasks and review of the task he done personally and the page could access his
 * profiles like linked in, or Instagram, or Facebook, or his own websites."
 *
 * That page. Licences show a verified tick only after the admin cleared them,
 * and the Aadhaar is masked to its last four digits for everyone but the admin.
 */
export default function Profile() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { account } = useAuth();

  const [data, setData] = useState<{
    user: PublicUser;
    pastTasks: { id: string; title: string; tag: string; budget: number; completedAt: string; role: string }[];
    reviews: Review[];
    activeTaskCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setData(await api.users.profile(id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load that profile.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <p className="font-display text-xl font-bold text-foreground">Profile not found</p>
        <Button className="mt-6" variant="outline" onClick={() => navigate(-1)}>Back</Button>
      </div>
    );
  }

  const { user, pastTasks, reviews, activeTaskCount } = data;
  const isSelf = user.id === account?.id;

  const links = [
    { key: "linkedin", icon: Linkedin, label: "LinkedIn" },
    { key: "instagram", icon: Instagram, label: "Instagram" },
    { key: "facebook", icon: Facebook, label: "Facebook" },
    { key: "website", icon: Globe, label: "Website" },
  ] as const;

  const activeLinks = links.filter((l) => user.links?.[l.key]);

  return (
    <PageTransition>
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <button
          onClick={() => navigate(-1)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>

        {/* Header */}
        <section className="card-interactive p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <Avatar user={user} size={88} />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl font-bold text-foreground">{user.name}</h1>
                <VerifiedBadge verified={user.verified} />
                <StrikeBadge strikes={user.strikes} />
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {user.headline ?? `@${user.username}`}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                <RatingStars value={user.rating} count={user.reviewCount} size={16} />
                <span className="text-muted-foreground">{user.completedTasks} tasks completed</span>
                {user.distanceLabel && (
                  <span className="inline-flex items-center gap-1 text-primary">
                    <MapPin className="h-3.5 w-3.5" /> {user.distanceLabel}
                  </span>
                )}
                {user.hourlyRate && (
                  <span className="font-display font-bold text-gradient">{money(user.hourlyRate)}/hr</span>
                )}
              </div>

              {user.bio && <p className="mt-4 leading-relaxed text-muted-foreground">{user.bio}</p>}

              {activeLinks.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {activeLinks.map((link) => (
                    <a
                      key={link.key}
                      href={user.links[link.key] as string}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      <link.icon className="h-3.5 w-3.5" /> {link.label}
                    </a>
                  ))}
                </div>
              )}
            </div>

            {!isSelf && (
              <Button
                variant="gradient"
                className="shrink-0"
                onClick={async () => {
                  try {
                    const { conversation } = await api.chat.start(user.id);
                    navigate(`/messages/${conversation.id}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Couldn't start that chat.");
                  }
                }}
              >
                <MessageCircle className="h-4 w-4" /> Message
              </Button>
            )}
          </div>

          {/* Verified identity summary */}
          {user.verified && (
            <div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-3">
              <Fact label="Qualification" value={user.qualification ?? "—"} />
              <Fact label="Aadhaar" value={user.aadhaarMasked ?? "—"} />
              <Fact label="Active tasks" value={String(activeTaskCount)} />
            </div>
          )}
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-6">
            {/* Past work */}
            <section className="card-interactive p-6">
              <h2 className="font-display text-lg font-bold text-foreground">Past tasks</h2>
              {pastTasks.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Nothing completed yet.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {pastTasks.map((task) => (
                    <li key={task.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface-1/50 p-4">
                      <Briefcase className="h-4 w-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <Link to={`/task/${task.id}`} className="truncate font-medium text-foreground hover:text-primary">
                          {task.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {task.role === "acceptor" ? "Completed the work" : "Posted it"} ·{" "}
                          {task.completedAt ? dateShort(task.completedAt) : "—"}
                        </p>
                      </div>
                      <span className="shrink-0 font-display text-sm font-bold text-gradient">{money(task.budget)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Reviews */}
            <section className="card-interactive p-6">
              <h2 className="font-display text-lg font-bold text-foreground">
                Reviews ({reviews.length})
              </h2>
              {reviews.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">No reviews yet.</p>
              ) : (
                <ul className="mt-4 space-y-4">
                  {reviews.map((review) => (
                    <li key={review.id} className="rounded-xl border border-border bg-surface-1/50 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-medium text-foreground">{review.reviewerName}</p>
                        <div className="flex shrink-0 gap-0.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={
                                n <= review.stars
                                  ? "h-3.5 w-3.5 fill-warning text-warning"
                                  : "h-3.5 w-3.5 text-muted-foreground/40"
                              }
                            />
                          ))}
                        </div>
                      </div>
                      <p className="mt-0.5 text-xs text-primary">{review.taskTitle}</p>
                      {review.comment && <p className="mt-2 text-sm text-muted-foreground">{review.comment}</p>}
                      <p className="mt-1.5 text-[11px] text-muted-foreground/70">{timeAgo(review.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Sidebar */}
          <div className="space-y-4">
            {user.skills.length > 0 && (
              <section className="card-interactive p-5">
                <h2 className="mb-3 font-display font-bold text-foreground">Skills</h2>
                <div className="flex flex-wrap gap-1.5">
                  {user.skills.map((skill) => (
                    <span key={skill} className="rounded-md border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                      {skill}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {user.interests.length > 0 && (
              <section className="card-interactive p-5">
                <h2 className="mb-3 font-display font-bold text-foreground">Interests</h2>
                <div className="flex flex-wrap gap-1.5">
                  {user.interests.map((interest) => (
                    <span key={interest} className="rounded-md bg-surface-2 px-2.5 py-1 text-xs text-muted-foreground">
                      {interest}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {/* Licences — the tick only appears once an admin checked it */}
            {user.licences.length > 0 && (
              <section className="card-interactive p-5">
                <h2 className="mb-3 font-display font-bold text-foreground">Licences &amp; certificates</h2>
                <ul className="space-y-2">
                  {user.licences.map((licence) => (
                    <li key={licence.id}>
                      <a
                        href={assetUrl(licence.fileUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 rounded-lg border border-border bg-surface-1/60 px-3 py-2 text-sm transition-colors hover:border-primary/40"
                      >
                        <FileCheck2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate text-foreground">{licence.title}</span>
                        {licence.verified ? (
                          <BadgeCheck className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <span className="shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">
                            unverified
                          </span>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {user.strikes > 0 && (
              <section className="rounded-2xl border border-destructive/30 bg-destructive/[0.07] p-5">
                <p className="flex items-center gap-2 font-display font-bold text-destructive">
                  <ShieldAlert className="h-4 w-4" /> {user.strikes} strike{user.strikes === 1 ? "" : "s"}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Strikes come from upheld scam reports or repeated lateness. Three ends the account.
                </p>
              </section>
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-semibold text-foreground">{value}</p>
    </div>
  );
}
