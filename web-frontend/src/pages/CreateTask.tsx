import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus, X, MapPin, IndianRupee, CalendarClock, Loader2, Radar, Info,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { PageTransition } from "@/components/motion";
import { PageHeader, TagBadge, LocationPrompt, money } from "@/components/common";
import type { TaskTag, Urgency, WorkMode } from "@/lib/types";

const TAGS: TaskTag[] = [
  "Technical", "Creative", "Manual", "Tutoring",
  "Consultation", "Delivery", "Household", "Other",
];

const WORK_MODES: { value: WorkMode; label: string }[] = [
  { value: "in_person", label: "In person" },
  { value: "online", label: "Online" },
  { value: "hybrid", label: "Hybrid" },
];

const URGENCIES: { value: Urgency; label: string; hint: string }[] = [
  { value: "flexible", label: "Flexible", hint: "Whenever someone's free" },
  { value: "soon", label: "Soon", hint: "In the next few days" },
  { value: "urgent", label: "Urgent", hint: "Today if possible" },
];

/**
 * Posting a task. The fields are exactly the ones the blueprint lists — title,
 * description, tag, location, budget, required skills, due date — and the task
 * is only visible to people inside 3 km of the point set here.
 */
export default function CreateTask() {
  const navigate = useNavigate();
  const { refreshFeed, refreshMyTasks, radiusKm } = useApp();
  const { account, shareLocation } = useAuth();

  const [form, setForm] = useState({
    title: "",
    description: "",
    tag: "" as TaskTag | "",
    budget: "",
    dueDate: "",
    workMode: "in_person" as WorkMode,
    urgency: "flexible" as Urgency,
    locationLabel: "",
  });
  const [skills, setSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const addSkill = () => {
    const value = skillDraft.trim();
    if (!value || skills.includes(value)) return setSkillDraft("");
    setSkills((s) => [...s, value]);
    setSkillDraft("");
  };

  const valid =
    form.title.trim().length >= 5 &&
    form.description.trim().length >= 15 &&
    form.tag !== "" &&
    Number(form.budget) > 0 &&
    form.dueDate !== "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || submitting) return;

    setSubmitting(true);
    try {
      const { task } = await api.tasks.create({
        title: form.title.trim(),
        description: form.description.trim(),
        tag: form.tag,
        skills,
        budget: Number(form.budget),
        dueDate: new Date(form.dueDate).toISOString(),
        workMode: form.workMode,
        urgency: form.urgency,
        // Falls back to the account's own fix, which the server already holds.
        location: account?.location
          ? { ...account.location, label: form.locationLabel.trim() || account.location.label }
          : undefined,
      });
      await Promise.all([refreshFeed(), refreshMyTasks()]);
      toast.success("Task posted — everyone within 3 km can see it now");
      navigate(`/task/${task.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't post the task.");
    } finally {
      setSubmitting(false);
    }
  };

  // A task with no point on the map cannot be scoped to a radius, so location
  // is a hard requirement rather than a nice-to-have.
  if (!account?.location) {
    return (
      <PageTransition>
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <PageHeader title="Post a task" subtitle="First, we need to know roughly where the work is." />
          <LocationPrompt />
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="New task"
          title="Post a task"
          subtitle={`People within ${radiusKm} km will see this. They see an approximate area, never your exact address.`}
        />

        <form onSubmit={submit} className="space-y-6">
          {/* What */}
          <section className="card-interactive space-y-5 p-6">
            <h2 className="font-display text-lg font-bold text-foreground">What needs doing?</h2>

            <div>
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="Fix the leaking kitchen tap"
                className="mt-1.5"
              />
            </div>

            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                rows={5}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="What exactly needs doing, what you'll provide, and anything the person should bring."
                className="mt-1.5 resize-none"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {form.description.trim().length}/15 characters minimum
              </p>
            </div>

            <div>
              <Label>Tag</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => set("tag", tag)}
                    className={
                      form.tag === tag
                        ? "rounded-full ring-2 ring-primary ring-offset-2 ring-offset-background"
                        : "rounded-full opacity-60 transition-opacity hover:opacity-100"
                    }
                  >
                    <TagBadge tag={tag} />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Label htmlFor="skill">Required skills</Label>
              <div className="mt-1.5 flex gap-2">
                <Input
                  id="skill"
                  value={skillDraft}
                  onChange={(e) => setSkillDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addSkill(); }
                  }}
                  placeholder="Plumbing, React, Tally…"
                />
                <Button type="button" variant="outline" onClick={addSkill} aria-label="Add skill">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {skills.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-sm font-medium text-primary"
                    >
                      {skill}
                      <button type="button" onClick={() => setSkills((s) => s.filter((x) => x !== skill))} aria-label={`Remove ${skill}`}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* When and how much */}
          <section className="card-interactive space-y-5 p-6">
            <h2 className="font-display text-lg font-bold text-foreground">Budget and timing</h2>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <Label htmlFor="budget">Budget</Label>
                <div className="relative mt-1.5">
                  <IndianRupee className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="budget"
                    inputMode="numeric"
                    value={form.budget}
                    onChange={(e) => set("budget", e.target.value.replace(/\D/g, ""))}
                    placeholder="1500"
                    className="pl-9"
                  />
                </div>
                {Number(form.budget) > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Held in escrow as {money(Number(form.budget))} once you hire someone.
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="dueDate">Due date</Label>
                <div className="relative mt-1.5">
                  <CalendarClock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="dueDate"
                    type="date"
                    min={new Date().toISOString().slice(0, 10)}
                    value={form.dueDate}
                    onChange={(e) => set("dueDate", e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <Label>Work mode</Label>
                <Select value={form.workMode} onValueChange={(v) => set("workMode", v as WorkMode)}>
                  <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {WORK_MODES.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Urgency</Label>
                <Select value={form.urgency} onValueChange={(v) => set("urgency", v as Urgency)}>
                  <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {URGENCIES.map((u) => (
                      <SelectItem key={u.value} value={u.value}>
                        {u.label} — <span className="text-muted-foreground">{u.hint}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </section>

          {/* Where */}
          <section className="card-interactive space-y-4 p-6">
            <h2 className="font-display text-lg font-bold text-foreground">Where</h2>

            <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/[0.06] px-4 py-3">
              <Radar className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <p className="text-sm text-muted-foreground">
                Posted at your current location. Only people within{" "}
                <span className="font-semibold text-primary">{radiusKm} km</span> will see it, and
                they see a rough area — the exact point never leaves the server.
              </p>
            </div>

            <div>
              <Label htmlFor="area">Area name (optional)</Label>
              <div className="relative mt-1.5">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="area"
                  value={form.locationLabel}
                  onChange={(e) => set("locationLabel", e.target.value)}
                  placeholder="Anna Nagar, near the bus stop"
                  className="pl-9"
                />
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Info className="h-3 w-3" /> A landmark helps. Don't put your full address here.
              </p>
            </div>
          </section>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
            <Button type="submit" variant="gradient" size="lg" disabled={!valid || submitting}>
              {submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Posting…</> : <><Plus className="h-4 w-4" /> Post task</>}
            </Button>
          </div>
        </form>
      </div>
    </PageTransition>
  );
}
