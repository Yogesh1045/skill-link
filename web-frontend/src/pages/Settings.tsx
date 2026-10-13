import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  User, MapPin, Shield, LogOut, Upload, Loader2, Check, X, Plus,
  Linkedin, Instagram, Facebook, Globe, Smartphone, ShieldAlert, FileCheck2,
  BadgeCheck, ShieldCheck, Wallet as WalletIcon,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { assetUrl } from "@/lib/config";
import { useAuth } from "@/auth/AuthStore";
import { useApp } from "@/store/AppStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PageTransition } from "@/components/motion";
import { PageHeader, Avatar, RatingStars, VerifiedBadge, money } from "@/components/common";
import { cn } from "@/lib/utils";

/**
 * Your account: profile, the location switch everything depends on, your
 * verification status, and the strikes on your record.
 */
export default function Settings() {
  const { account, logout, refresh, shareLocation } = useAuth();
  const { wallet, refreshNearby } = useApp();

  const [form, setForm] = useState({
    name: account?.name ?? "",
    headline: account?.headline ?? "",
    bio: account?.bio ?? "",
    hourlyRate: account?.hourlyRate ? String(account.hourlyRate) : "",
    linkedin: account?.links?.linkedin ?? "",
    instagram: account?.links?.instagram ?? "",
    facebook: account?.links?.facebook ?? "",
    website: account?.links?.website ?? "",
  });
  const [skills, setSkills] = useState<string[]>(account?.skills ?? []);
  const [skillDraft, setSkillDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);

  if (!account) return null;

  const set = (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    setSaving(true);
    try {
      await api.users.updateMe({
        name: form.name.trim(),
        headline: form.headline.trim() || null,
        bio: form.bio.trim() || null,
        hourlyRate: form.hourlyRate ? Number(form.hourlyRate) : null,
        skills,
        links: {
          linkedin: form.linkedin.trim() || null,
          instagram: form.instagram.trim() || null,
          facebook: form.facebook.trim() || null,
          website: form.website.trim() || null,
        },
      });
      await refresh();
      toast.success("Profile saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file: File) => {
    try {
      const data = new FormData();
      data.set("avatar", file);
      await api.users.uploadAvatar(data);
      await refresh();
      toast.success("Photo updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't upload that.");
    }
  };

  const verification = account.verification ?? { status: "not_required", licences: [] };

  return (
    <PageTransition>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader eyebrow="Account" title="Settings" subtitle="Your profile, location and verification." />

        {/* Identity */}
        <Section icon={User} title="Profile">
          <div className="flex flex-wrap items-center gap-4">
            <button onClick={() => avatarInput.current?.click()} className="group relative">
              <Avatar user={account} size={72} />
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70 opacity-0 transition-opacity group-hover:opacity-100">
                <Upload className="h-5 w-5 text-foreground" />
              </span>
            </button>
            <input
              ref={avatarInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAvatar(f); }}
            />

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-lg font-bold text-foreground">{account.name}</p>
                <VerifiedBadge verified={verification.status === "approved"} />
                {account.isAdmin && (
                  <span className="rounded-full border border-violet/30 bg-violet/12 px-2 py-0.5 text-[11px] font-bold text-violet">
                    Admin
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">@{account.username} · +91 {account.phone}</p>
              <div className="mt-1"><RatingStars value={account.rating} count={account.reviewCount} /></div>
            </div>

            <Button asChild variant="outline" size="sm" className="ml-auto">
              <Link to={`/profile/${account.id}`}>View public profile</Link>
            </Button>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="name">Full name</Label>
              <Input id="name" value={form.name} onChange={set("name")} className="mt-1.5" />
            </div>
            <div>
              <Label htmlFor="headline">Headline</Label>
              <Input id="headline" value={form.headline} onChange={set("headline")} placeholder="Electrician, 6 years" className="mt-1.5" />
            </div>
          </div>

          <div className="mt-4">
            <Label htmlFor="bio">About you</Label>
            <Textarea id="bio" rows={3} value={form.bio} onChange={set("bio")} className="mt-1.5 resize-none" />
          </div>

          <div className="mt-4">
            <Label htmlFor="rate">Hourly rate (₹)</Label>
            <Input
              id="rate"
              inputMode="numeric"
              value={form.hourlyRate}
              onChange={(e) => setForm((f) => ({ ...f, hourlyRate: e.target.value.replace(/\D/g, "") }))}
              placeholder="400"
              className="mt-1.5 w-40"
            />
          </div>

          <div className="mt-4">
            <Label>Skills</Label>
            <div className="mt-1.5 flex gap-2">
              <Input
                value={skillDraft}
                onChange={(e) => setSkillDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== ",") return;
                  e.preventDefault();
                  const value = skillDraft.trim();
                  if (value && !skills.includes(value)) setSkills((s) => [...s, value]);
                  setSkillDraft("");
                }}
                placeholder="Add a skill and press Enter"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const value = skillDraft.trim();
                  if (value && !skills.includes(value)) setSkills((s) => [...s, value]);
                  setSkillDraft("");
                }}
                aria-label="Add skill"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            {skills.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {skills.map((skill) => (
                  <span key={skill} className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
                    {skill}
                    <button onClick={() => setSkills((s) => s.filter((x) => x !== skill))} aria-label={`Remove ${skill}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <LinkField icon={Linkedin} value={form.linkedin} onChange={set("linkedin")} placeholder="LinkedIn URL" />
            <LinkField icon={Instagram} value={form.instagram} onChange={set("instagram")} placeholder="Instagram URL" />
            <LinkField icon={Facebook} value={form.facebook} onChange={set("facebook")} placeholder="Facebook URL" />
            <LinkField icon={Globe} value={form.website} onChange={set("website")} placeholder="Your website" />
          </div>

          <Button variant="gradient" className="mt-5" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save profile
          </Button>
        </Section>

        {/* Location */}
        <Section icon={MapPin} title="Location">
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-foreground">
                {account.shareLocation ? "Sharing your approximate location" : "Location is off"}
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Tasks and people are matched within 3 km. Others only ever see a
                blurred point around ±250 m — never your exact position.
              </p>
            </div>
            <Switch
              checked={!!account.shareLocation}
              onCheckedChange={async (checked) => {
                if (!checked) {
                  await api.auth.setLocation({ share: false });
                  await refresh();
                  toast.info("Location sharing off");
                  return;
                }
                setLocating(true);
                const ok = await shareLocation();
                setLocating(false);
                if (ok) { toast.success("Location on"); refreshNearby(); }
                else toast.error("Couldn't get your location. Allow it in your browser.");
              }}
            />
          </div>
          {locating && (
            <p className="mt-3 inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Getting your location…
            </p>
          )}
        </Section>

        {/* Verification */}
        <Section icon={Shield} title="Verification">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={cn(
                "rounded-full border px-3 py-1 text-sm font-semibold capitalize",
                verification.status === "approved"
                  ? "border-success/30 bg-success/12 text-success"
                  : verification.status === "pending"
                    ? "border-warning/30 bg-warning/12 text-warning"
                    : verification.status === "rejected"
                      ? "border-destructive/30 bg-destructive/12 text-destructive"
                      : "border-border bg-muted/40 text-muted-foreground",
              )}
            >
              {verification.status.replace("_", " ")}
            </span>
            <p className="text-sm text-muted-foreground">
              {verification.status === "approved"
                ? "You can accept tasks around you."
                : verification.status === "pending"
                  ? "The admin is reviewing your details."
                  : verification.status === "rejected"
                    ? verification.adminNote ?? "Your submission was sent back."
                    : "Only needed if you want to accept tasks."}
            </p>
          </div>

          {verification.licences?.length > 0 && (
            <ul className="mt-4 space-y-2">
              {verification.licences.map((licence) => (
                <li key={licence.id}>
                  <a
                    href={assetUrl(licence.fileUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-lg border border-border bg-surface-1/60 px-3 py-2 text-sm hover:border-primary/40"
                  >
                    <FileCheck2 className="h-4 w-4 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{licence.title}</span>
                    {licence.verified && <BadgeCheck className="h-4 w-4 text-success" />}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* Record */}
        <Section icon={ShieldAlert} title="Your record">
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Rating" value={account.rating.toFixed(1)} />
            <Stat label="Tasks completed" value={String(account.completedTasks)} />
            <Stat label="Strikes" value={`${account.strikes} of 3`} danger={account.strikes > 0} />
          </div>

          {account.strikeLog?.length > 0 && (
            <ul className="mt-4 space-y-2">
              {account.strikeLog.map((strike) => (
                <li key={strike.id} className="rounded-xl border border-destructive/25 bg-destructive/[0.06] px-4 py-2.5 text-sm">
                  <span className="font-medium text-foreground">{strike.reason}</span>
                  <span className="ml-2 text-destructive">{money(strike.fine)} fine</span>
                </li>
              ))}
            </ul>
          )}

          {account.finesOwed > 0 && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/[0.07] px-4 py-3">
              <WalletIcon className="h-4 w-4 shrink-0 text-destructive" />
              <p className="min-w-0 flex-1 text-sm text-foreground">
                {money(account.finesOwed)} outstanding · wallet balance {money(wallet.balance)}
              </p>
              <Button asChild size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10">
                <Link to="/wallet">Pay</Link>
              </Button>
            </div>
          )}
        </Section>

        {/* The admin console is a separate page, so it needs a way in. */}
        {account.isAdmin && (
          <Section icon={ShieldCheck} title="Admin console">
            <p className="text-sm text-muted-foreground">
              Approvals, strikes and reports live on their own page, separate from
              this app. It opens in a new tab and has its own sign-in.
            </p>
            <Button asChild variant="gradient" className="mt-4">
              <a href="/admin" target="_blank" rel="noreferrer">
                <ShieldCheck className="h-4 w-4" /> Open the admin page
              </a>
            </Button>
          </Section>
        )}

        {/* Session */}
        <Section icon={Smartphone} title="This session">
          <p className="text-sm text-muted-foreground">
            Signed in as <span className="font-semibold text-foreground">@{account.username}</span>.
            The website has no sign-in — signing out just returns to the account
            picker, and you can come straight back in from there.
          </p>
          <Button
            variant="outline"
            className="mt-4 border-destructive/40 text-destructive hover:bg-destructive/10"
            onClick={logout}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </Section>
      </div>
    </PageTransition>
  );
}

/* ------------------------------------------------------------------ */

function Section({
  icon: Icon, title, children,
}: { icon: typeof User; title: string; children: React.ReactNode }) {
  return (
    <section className="card-interactive mb-6 p-6">
      <h2 className="mb-5 flex items-center gap-2 font-display text-lg font-bold text-foreground">
        <Icon className="h-5 w-5 text-primary" /> {title}
      </h2>
      {children}
    </section>
  );
}

function LinkField({
  icon: Icon, value, onChange, placeholder,
}: {
  icon: typeof Globe;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={value} onChange={onChange} placeholder={placeholder} className="pl-9" />
    </div>
  );
}

function Stat({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-surface-1/50 px-4 py-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 font-display text-xl font-bold", danger ? "text-destructive" : "text-foreground")}>
        {value}
      </p>
    </div>
  );
}
