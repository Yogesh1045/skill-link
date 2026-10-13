import { useState } from "react";
import { motion } from "framer-motion";
import {
  Briefcase, HardHat, Sparkles, ShieldCheck, Clock, X, Plus, Upload,
  FileCheck2, Ban, RefreshCw,
} from "lucide-react";
import { useAuth } from "@/auth/AuthStore";
import {
  AUTH, AuthShell, AuthLabel, AuthInput, AuthTextarea, AuthButton, AuthLink, FieldError,
} from "./AuthShell";
import type { Role } from "@/lib/types";

/**
 * Everything between "account created" and "you're in".
 *
 * The fork the blueprint describes: people who only want to post tasks go
 * straight to the dashboard, and anyone who wants to accept work has to hand
 * over their qualification, Aadhaar and licences for the admin to approve.
 */
export default function Onboarding() {
  const { step } = useAuth();

  if (step === "role") return <RoleStep />;
  if (step === "provider_details") return <DetailsStep />;
  if (step === "rejected") return <RejectedScreen />;
  if (step === "banned") return <BannedScreen />;
  return <PendingScreen />;
}

/* ------------------------------------------------------------------ */
/* Which side of the marketplace are you on?                           */
/* ------------------------------------------------------------------ */

const roles: { value: Role; title: string; blurb: string; icon: typeof Briefcase; note: string }[] = [
  {
    value: "poster",
    title: "I'm here to post tasks",
    blurb: "Get work done by verified people within 3 km of you.",
    icon: Briefcase,
    note: "Straight in — no approval needed.",
  },
  {
    value: "acceptor",
    title: "I'm here to accept tasks",
    blurb: "Find paid work nearby that matches your skills.",
    icon: HardHat,
    note: "Needs admin approval of your details.",
  },
  {
    value: "both",
    title: "Both",
    blurb: "Post work when you need it, take work when you're free.",
    icon: Sparkles,
    note: "Needs admin approval of your details.",
  },
];

function RoleStep() {
  const { chooseRole, busy } = useAuth();
  const [picked, setPicked] = useState<Role | null>(null);

  return (
    <AuthShell wide>
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>What brings you here?</h2>
          <p className="mt-1 text-sm" style={{ color: AUTH.text2 }}>
            You can change this later in Settings.
          </p>
        </div>

        <div className="grid gap-3">
          {roles.map((role) => {
            const active = picked === role.value;
            return (
              <button
                key={role.value}
                onClick={() => setPicked(role.value)}
                className="flex items-start gap-4 rounded-2xl border-2 p-4 text-left transition-all hover:-translate-y-0.5"
                style={{
                  borderColor: active ? AUTH.primary : AUTH.border,
                  background: active ? `${AUTH.primary}0A` : AUTH.card,
                }}
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                  style={{ background: active ? AUTH.primary : AUTH.input, color: active ? "#fff" : AUTH.text2 }}
                >
                  <role.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-bold" style={{ color: AUTH.text }}>{role.title}</span>
                  <span className="mt-0.5 block text-sm" style={{ color: AUTH.text2 }}>{role.blurb}</span>
                  <span className="mt-1.5 block text-xs font-semibold" style={{ color: AUTH.primary }}>
                    {role.note}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <AuthButton onClick={() => picked && chooseRole(picked)} disabled={!picked || busy}>
          {busy ? "Saving…" : "Continue"}
        </AuthButton>
      </div>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/* Acceptor details — what the admin reviews                           */
/* ------------------------------------------------------------------ */

function DetailsStep() {
  const { account, submitProviderProfile, busy, error } = useAuth();

  const [form, setForm] = useState({
    fullName: account?.name ?? "",
    qualification: "",
    aadhaar: "",
    experience: "",
    headline: "",
    hourlyRate: "",
    linkedin: "",
    instagram: "",
    facebook: "",
    website: "",
  });
  const [skills, setSkills] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);

  const set = (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const aadhaarDigits = form.aadhaar.replace(/\D/g, "").slice(0, 12);
  const valid =
    form.fullName.trim().length >= 3 &&
    form.qualification.trim().length > 0 &&
    aadhaarDigits.length === 12 &&
    skills.length > 0;

  const submit = () =>
    submitProviderProfile({
      ...form,
      aadhaar: aadhaarDigits,
      hourlyRate: form.hourlyRate ? Number(form.hourlyRate) : undefined,
      skills,
      interests,
      licences: files,
      licenceTitles: files.map((f) => f.name),
    });

  return (
    <AuthShell wide>
      <form onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }} className="space-y-5">
        <div>
          <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>Your acceptor details</h2>
          <p className="mt-1 text-sm" style={{ color: AUTH.text2 }}>
            The admin checks these before you can take on work. Everything here
            is stored on the SKILL LINK server on your own network.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <AuthLabel htmlFor="fullName">Full name (as on your ID)</AuthLabel>
            <AuthInput id="fullName" value={form.fullName} onChange={set("fullName")} placeholder="Yogesh R" />
          </div>

          <div>
            <AuthLabel htmlFor="qualification">Qualification</AuthLabel>
            <AuthInput
              id="qualification"
              value={form.qualification}
              onChange={set("qualification")}
              placeholder="B.E Computer Science"
            />
          </div>

          <div>
            <AuthLabel htmlFor="aadhaar">Aadhaar number</AuthLabel>
            <AuthInput
              id="aadhaar"
              inputMode="numeric"
              value={aadhaarDigits.replace(/(\d{4})(?=\d)/g, "$1 ")}
              onChange={set("aadhaar")}
              placeholder="1234 5678 9012"
            />
            <p className="mt-1 text-xs" style={{ color: AUTH.text2 }}>
              Only the admin sees this. Everyone else sees the last 4 digits.
            </p>
          </div>
        </div>

        <ChipField
          label="Skills you can be hired for"
          placeholder="Plumbing, React, Tutoring…"
          values={skills}
          onChange={setSkills}
        />

        <ChipField
          label="Interests (optional)"
          placeholder="What kind of work you enjoy"
          values={interests}
          onChange={setInterests}
        />

        <div>
          <AuthLabel htmlFor="experience">Experience</AuthLabel>
          <AuthTextarea
            id="experience"
            rows={3}
            value={form.experience}
            onChange={set("experience")}
            placeholder="Where you've worked, what you've done, how long."
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <AuthLabel htmlFor="headline">Headline (optional)</AuthLabel>
            <AuthInput id="headline" value={form.headline} onChange={set("headline")} placeholder="Electrician, 6 years" />
          </div>
          <div>
            <AuthLabel htmlFor="hourlyRate">Hourly rate ₹ (optional)</AuthLabel>
            <AuthInput id="hourlyRate" inputMode="numeric" value={form.hourlyRate} onChange={set("hourlyRate")} placeholder="400" />
          </div>
        </div>

        {/* "the page could access his profiles like linked in, or Instagram…" */}
        <div>
          <AuthLabel>Your profiles (optional)</AuthLabel>
          <div className="grid gap-3 sm:grid-cols-2">
            <AuthInput value={form.linkedin} onChange={set("linkedin")} placeholder="LinkedIn URL" />
            <AuthInput value={form.instagram} onChange={set("instagram")} placeholder="Instagram URL" />
            <AuthInput value={form.facebook} onChange={set("facebook")} placeholder="Facebook URL" />
            <AuthInput value={form.website} onChange={set("website")} placeholder="Your website" />
          </div>
        </div>

        {/* "based on the skill he registered he has to apply his licence" */}
        <div>
          <AuthLabel>Licences & certificates</AuthLabel>
          <label
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors"
            style={{ borderColor: AUTH.border, background: AUTH.input }}
          >
            <Upload className="mb-2 h-6 w-6" style={{ color: AUTH.text2 }} />
            <span className="text-sm font-semibold" style={{ color: AUTH.text }}>
              Upload licences, certificates or ID proof
            </span>
            <span className="mt-0.5 text-xs" style={{ color: AUTH.text2 }}>
              Images or PDF, up to 6 files
            </span>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 6))}
            />
          </label>

          {files.length > 0 && (
            <ul className="mt-3 space-y-2">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${index}`}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm"
                  style={{ background: AUTH.input, color: AUTH.text }}
                >
                  <FileCheck2 className="h-4 w-4 shrink-0" style={{ color: AUTH.primary }} />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((f) => f.filter((_, i) => i !== index))}
                    aria-label={`Remove ${file.name}`}
                  >
                    <X className="h-4 w-4" style={{ color: AUTH.text2 }} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <FieldError>{error}</FieldError>

        <AuthButton type="submit" disabled={!valid || busy}>
          {busy ? "Submitting…" : "Submit for approval"}
        </AuthButton>
      </form>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/* Chip input                                                          */
/* ------------------------------------------------------------------ */

function ChipField({
  label, placeholder, values, onChange,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const value = draft.trim();
    if (!value || values.includes(value)) return setDraft("");
    onChange([...values, value]);
    setDraft("");
  };

  return (
    <div>
      <AuthLabel>{label}</AuthLabel>
      <div className="flex gap-2">
        <AuthInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => {
            // Enter must not submit the surrounding form here.
            if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
          }}
        />
        <button
          type="button"
          onClick={add}
          className="shrink-0 rounded-2xl px-4 font-bold"
          style={{ background: AUTH.primary }}
          aria-label={`Add to ${label}`}
        >
          <Plus className="h-5 w-5" />
        </button>
      </div>
      {values.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {values.map((value) => (
            <span
              key={value}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium"
              style={{ background: `${AUTH.primary}12`, color: AUTH.primary }}
            >
              {value}
              <button type="button" onClick={() => onChange(values.filter((v) => v !== value))} aria-label={`Remove ${value}`}>
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Waiting on the admin                                                */
/* ------------------------------------------------------------------ */

function PendingScreen() {
  const { account, logout, refresh } = useAuth();

  return (
    <AuthShell>
      <div className="text-center">
        <motion.div
          animate={{ scale: [1, 1.06, 1] }}
          transition={{ repeat: Infinity, duration: 2.4 }}
          className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl"
          style={{ background: `${AUTH.primary}12`, color: AUTH.primary }}
        >
          <ShieldCheck className="h-8 w-8" />
        </motion.div>

        <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>Waiting for approval</h2>
        <p className="mt-2 text-sm" style={{ color: AUTH.text2 }}>
          Your details are with the admin. As soon as they approve you, this
          screen moves on by itself — you don't need to refresh.
        </p>

        <div
          className="mt-5 space-y-2 rounded-2xl px-4 py-3 text-left text-sm"
          style={{ background: AUTH.input, color: AUTH.text2 }}
        >
          <Row label="Name" value={account?.verification?.fullName ?? account?.name} />
          <Row label="Qualification" value={account?.verification?.qualification} />
          <Row label="Skills" value={account?.skills?.join(", ")} />
          <Row label="Licences" value={`${account?.verification?.licences?.length ?? 0} uploaded`} />
        </div>

        <div className="mt-5 flex items-center justify-center gap-2 text-xs" style={{ color: AUTH.text2 }}>
          <Clock className="h-3.5 w-3.5" /> Submitted just now — an admin reviews it manually
        </div>

        <div className="mt-6 space-y-3">
          <AuthButton variant="ghost" onClick={refresh}>
            <span className="inline-flex items-center gap-2">
              <RefreshCw className="h-4 w-4" /> Check again
            </span>
          </AuthButton>
          <AuthLink onClick={logout}>Sign out</AuthLink>
        </div>
      </div>
    </AuthShell>
  );
}

function RejectedScreen() {
  const { account, logout, chooseRole } = useAuth();

  return (
    <AuthShell>
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-warning/10 text-warning">
          <ShieldCheck className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>Your details need another look</h2>
        <p className="mt-2 text-sm" style={{ color: AUTH.text2 }}>
          {account?.verification?.adminNote ?? "The admin asked for changes before approving you."}
        </p>

        <div className="mt-6 space-y-3">
          {/* Re-picking the acceptor role puts the form back in front of them. */}
          <AuthButton onClick={() => chooseRole(account?.role ?? "acceptor")}>
            Update my details
          </AuthButton>
          <AuthLink onClick={logout}>Sign out</AuthLink>
        </div>
      </div>
    </AuthShell>
  );
}

function BannedScreen() {
  const { logout } = useAuth();

  return (
    <AuthShell>
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <Ban className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>This account is banned</h2>
        <p className="mt-2 text-sm" style={{ color: AUTH.text2 }}>
          Three strikes ends an account. Contact the admin if you think this is a mistake.
        </p>
        <div className="mt-6">
          <AuthButton onClick={logout}>Sign out</AuthButton>
        </div>
      </div>
    </AuthShell>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div className="flex gap-3">
      <span className="w-24 shrink-0 font-semibold" style={{ color: AUTH.text }}>{label}</span>
      <span className="min-w-0 flex-1 break-words">{value}</span>
    </div>
  );
}
