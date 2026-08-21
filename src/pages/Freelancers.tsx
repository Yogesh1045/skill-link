import { useState, useMemo } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  Search, Users, Building2, MapPin, MessageCircle, Plus, X, Loader2,
  Upload, IndianRupee, UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { assetUrl } from "@/lib/config";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { PageTransition, Stagger, Reveal } from "@/components/motion";
import {
  PageHeader, EmptyState, Avatar, RatingStars, VerifiedBadge, StrikeBadge,
  LocationPrompt, money,
} from "@/components/common";

/**
 * Who you can hire nearby: individual approved acceptors, and the registered
 * teams and companies the blueprint's freelance page describes.
 */
export default function Freelancers() {
  const navigate = useNavigate();
  const { nearbyPeople, teams, radiusKm, refreshNearby, refreshTeams, refreshWallet } = useApp();
  const { account, shareLocation } = useAuth();
  const [query, setQuery] = useState("");
  const [locating, setLocating] = useState(false);

  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nearbyPeople;
    return nearbyPeople.filter((p) =>
      [p.name, p.headline ?? "", ...p.skills].some((v) => v.toLowerCase().includes(q)),
    );
  }, [nearbyPeople, query]);

  const visibleTeams = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter((t) => [t.name, t.tagline, ...t.skills].some((v) => v.toLowerCase().includes(q)));
  }, [teams, query]);

  const message = async (userId: string) => {
    try {
      const { conversation } = await api.chat.start(userId);
      navigate(`/messages/${conversation.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start that chat.");
    }
  };

  if (!account?.shareLocation) {
    return (
      <PageTransition>
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <PageHeader title="Find freelancers" subtitle="People are matched by how close they are to you." />
          <LocationPrompt />
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow={`Within ${radiusKm} km`}
          title="Find freelancers"
          subtitle="Verified individuals and registered teams around you."
          actions={<RegisterTeamDialog onDone={() => { refreshTeams(); refreshWallet(); }} />}
        />

        <div className="relative mb-6 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or skill…"
            className="h-11 rounded-xl pl-9"
          />
        </div>

        <Tabs defaultValue="people">
          <TabsList className="mb-6">
            <TabsTrigger value="people">People ({people.length})</TabsTrigger>
            <TabsTrigger value="teams">Teams &amp; companies ({visibleTeams.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="people">
            {people.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Nobody approved nearby yet"
                description={`People who sign up within ${radiusKm} km and clear admin approval appear here. Everyone listed has had their qualification, ID and licences checked.`}
              />
            ) : (
              <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {people.map((person) => (
                  <Reveal key={person.id}>
                    <div className="card-interactive flex h-full flex-col p-5">
                      <div className="flex items-start gap-3">
                        <Avatar user={person} size={52} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link to={`/profile/${person.id}`} className="truncate font-display font-bold text-foreground hover:text-primary">
                              {person.name}
                            </Link>
                            <VerifiedBadge verified={person.verified} />
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {person.headline ?? person.qualification ?? `@${person.username}`}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <RatingStars value={person.rating} count={person.reviewCount} />
                            <StrikeBadge strikes={person.strikes} />
                          </div>
                        </div>
                      </div>

                      {person.skills.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {person.skills.slice(0, 4).map((skill) => (
                            <span key={skill} className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                              {skill}
                            </span>
                          ))}
                          {person.skills.length > 4 && (
                            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] text-muted-foreground">
                              +{person.skills.length - 4}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-4 flex items-center gap-3 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 text-primary">
                          <MapPin className="h-3.5 w-3.5" /> {person.distanceLabel}
                        </span>
                        <span>{person.completedTasks} done</span>
                        {person.hourlyRate && <span className="ml-auto font-semibold text-foreground">{money(person.hourlyRate)}/hr</span>}
                      </div>

                      <div className="mt-4 flex gap-2 border-t border-border pt-4">
                        <Button asChild size="sm" variant="outline" className="flex-1">
                          <Link to={`/profile/${person.id}`}>View profile</Link>
                        </Button>
                        <Button size="sm" variant="gradient" className="flex-1" onClick={() => message(person.id)}>
                          <MessageCircle className="h-3.5 w-3.5" /> Message
                        </Button>
                      </div>
                    </div>
                  </Reveal>
                ))}
              </Stagger>
            )}
          </TabsContent>

          <TabsContent value="teams">
            {visibleTeams.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No teams registered yet"
                description="A team or company can list itself for a one-off fee. Clients then see the whole crew and hire them together."
                action={<RegisterTeamDialog onDone={() => { refreshTeams(); refreshWallet(); }} />}
              />
            ) : (
              <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleTeams.map((team) => (
                  <Reveal key={team.id}>
                    <div className="card-interactive flex h-full flex-col p-5">
                      <div className="flex items-start gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-brand text-primary-foreground">
                          {team.logoUrl ? (
                            <img src={assetUrl(team.logoUrl)} alt={team.name} className="h-full w-full object-cover" />
                          ) : (
                            <Building2 className="h-6 w-6" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-display font-bold text-foreground">{team.name}</p>
                          <p className="truncate text-xs capitalize text-muted-foreground">
                            {team.kind} · {team.members.length} member{team.members.length === 1 ? "" : "s"}
                          </p>
                          {team.distanceKm != null && (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary">
                              <MapPin className="h-3 w-3" /> {team.distanceKm.toFixed(1)} km
                            </p>
                          )}
                        </div>
                      </div>

                      {team.tagline && <p className="mt-3 text-sm text-muted-foreground">{team.tagline}</p>}

                      {team.skills.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {team.skills.slice(0, 5).map((skill) => (
                            <span key={skill} className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}

                      {team.members.length > 0 && (
                        <ul className="mt-3 space-y-1">
                          {team.members.slice(0, 4).map((member, index) => (
                            <li key={index} className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-3 text-[9px] font-bold text-foreground">
                                {member.name.slice(0, 1).toUpperCase()}
                              </span>
                              {member.name}
                              <span className="text-muted-foreground/60">· {member.role}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="mt-auto flex items-center justify-between border-t border-border pt-4">
                        {team.rate ? (
                          <span className="font-display font-bold text-gradient">{money(team.rate)}/hr</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Rate on request</span>
                        )}
                        <Button
                          size="sm"
                          variant="gradient"
                          disabled={team.ownerId === account?.id}
                          onClick={async () => {
                            try {
                              const { conversationId } = await api.users.hireTeam(team.id);
                              toast.success(`Message sent to ${team.name}`);
                              navigate(`/messages/${conversationId}`);
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Couldn't do that.");
                            }
                          }}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          {team.ownerId === account?.id ? "Your team" : "Hire team"}
                        </Button>
                      </div>
                    </div>
                  </Reveal>
                ))}
              </Stagger>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </PageTransition>
  );
}

/* ------------------------------------------------------------------ */
/* Registering a team                                                  */
/* ------------------------------------------------------------------ */

const LISTING_FEE = 499;

function RegisterTeamDialog({ onDone }: { onDone: () => void }) {
  const { wallet } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", kind: "team", tagline: "", about: "", rate: "" });
  const [skills, setSkills] = useState("");
  const [members, setMembers] = useState<{ name: string; role: string }[]>([{ name: "", role: "" }]);
  const [logo, setLogo] = useState<File | null>(null);

  const set = (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async () => {
    setBusy(true);
    try {
      const data = new FormData();
      data.set("name", form.name.trim());
      data.set("kind", form.kind);
      data.set("tagline", form.tagline);
      data.set("about", form.about);
      if (form.rate) data.set("rate", form.rate);
      data.set("skills", JSON.stringify(skills.split(",").map((s) => s.trim()).filter(Boolean)));
      data.set("members", JSON.stringify(members.filter((m) => m.name.trim())));
      if (logo) data.set("logo", logo);

      await api.users.createTeam(data);
      toast.success(`${form.name} is listed — clients within 3 km can hire you`);
      setOpen(false);
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't register the team.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="gradient"><Building2 className="h-4 w-4" /> Register a team</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Register your team or company</DialogTitle>
          <DialogDescription>
            A one-off {money(LISTING_FEE)} listing fee puts your whole crew in front
            of clients nearby, who can then hire you together.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="team-name">Name</Label>
            <Input id="team-name" value={form.name} onChange={set("name")} placeholder="FixIt Crew" className="mt-1.5" />
          </div>

          <div className="flex gap-2">
            {(["team", "company"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setForm((f) => ({ ...f, kind }))}
                className={
                  form.kind === kind
                    ? "flex-1 rounded-xl border-2 border-primary bg-primary/10 px-4 py-2.5 text-sm font-semibold capitalize text-primary"
                    : "flex-1 rounded-xl border-2 border-border px-4 py-2.5 text-sm font-medium capitalize text-muted-foreground"
                }
              >
                {kind}
              </button>
            ))}
          </div>

          <div>
            <Label htmlFor="tagline">Tagline</Label>
            <Input id="tagline" value={form.tagline} onChange={set("tagline")} placeholder="Plumbing and wiring, same day" className="mt-1.5" />
          </div>

          <div>
            <Label htmlFor="team-skills">Skills (comma separated)</Label>
            <Input id="team-skills" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Plumbing, Electrical, Carpentry" className="mt-1.5" />
          </div>

          <div>
            <Label>Members</Label>
            <div className="mt-1.5 space-y-2">
              {members.map((member, index) => (
                <div key={index} className="flex gap-2">
                  <Input
                    value={member.name}
                    onChange={(e) => setMembers((m) => m.map((x, i) => (i === index ? { ...x, name: e.target.value } : x)))}
                    placeholder="Name"
                  />
                  <Input
                    value={member.role}
                    onChange={(e) => setMembers((m) => m.map((x, i) => (i === index ? { ...x, role: e.target.value } : x)))}
                    placeholder="Role"
                    className="w-32"
                  />
                  {members.length > 1 && (
                    <button type="button" onClick={() => setMembers((m) => m.filter((_, i) => i !== index))} aria-label="Remove member">
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2"
              onClick={() => setMembers((m) => [...m, { name: "", role: "" }])}
            >
              <Plus className="h-3.5 w-3.5" /> Add member
            </Button>
          </div>

          <div>
            <Label htmlFor="rate">Hourly rate (optional)</Label>
            <div className="relative mt-1.5">
              <IndianRupee className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="rate" inputMode="numeric" value={form.rate} onChange={set("rate")} placeholder="800" className="pl-9" />
            </div>
          </div>

          <div>
            <Label>Logo (optional)</Label>
            <label className="mt-1.5 flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-border bg-surface-1/50 px-4 py-3 text-sm text-muted-foreground hover:border-primary/40">
              <Upload className="h-4 w-4" />
              {logo ? logo.name : "Choose an image"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
            </label>
          </div>

          <p className="rounded-xl bg-surface-2 px-4 py-3 text-xs text-muted-foreground">
            Your wallet balance is {money(wallet.balance)}. The {money(LISTING_FEE)} fee
            comes out of it when you register.
          </p>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="gradient" onClick={submit} disabled={form.name.trim().length < 2 || busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />}
            Register for {money(LISTING_FEE)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
