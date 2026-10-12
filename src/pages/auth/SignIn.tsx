import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, ServerCrash } from "lucide-react";
import { useAuth } from "@/auth/AuthStore";
import { AUTH, AuthShell, AuthButton, AuthInput, AuthLabel, AuthLink, FieldError } from "./AuthShell";
import GoogleButton from "./GoogleButton";

/**
 * Signing in with a password.
 *
 * One screen, two modes. Signing in takes anything that identifies the account
 * — username, email or phone number — and the server works out which it is.
 * Creating one takes a username, an email address and a password typed twice.
 *
 * Nothing is verified at this door: whoever picks the username and password
 * owns the account, and the email address is a contact detail rather than proof
 * of anything. What stands between a new account and the app is onboarding —
 * the role choice, and for providers the whole profile form — which is where
 * the real details get collected.
 */
export default function SignIn() {
  const { serverReachable } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  return (
    <AuthShell>
      {!serverReachable && <ServerDown />}
      {mode === "signin" ? (
        <SignInForm onSwitch={() => setMode("signup")} />
      ) : (
        <SignUpForm onSwitch={() => setMode("signin")} />
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/* Signing in                                                          */
/* ------------------------------------------------------------------ */

function SignInForm({ onSwitch }: { onSwitch: () => void }) {
  const { busy, error, login, clearError, useAccountSwitcher } = useAuth();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  return (
    <form
      onSubmit={(event) => { event.preventDefault(); login(identifier, password); }}
    >
      <h2 className="text-2xl font-black" style={{ color: AUTH.text }}>Welcome back</h2>
      <p className="mt-1 text-sm" style={{ color: AUTH.text2 }}>
        Sign in to post work or pick up a job.
      </p>

      <div className="mt-6">
        <AuthLabel htmlFor="identifier">Username, email or mobile number</AuthLabel>
        <AuthInput
          id="identifier"
          ref={first}
          value={identifier}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => { setIdentifier(event.target.value); clearError(); }}
        />
      </div>

      <div className="mt-4">
        <AuthLabel htmlFor="password">Password</AuthLabel>
        <PasswordInput
          id="password"
          value={password}
          autoComplete="current-password"
          onChange={(event) => { setPassword(event.target.value); clearError(); }}
        />
        <FieldError>{error}</FieldError>
      </div>

      <div className="mt-6">
        <AuthButton type="submit" disabled={busy || !identifier.trim() || !password}>
          {busy ? <Spinner label="Signing in…" /> : "Sign in"}
        </AuthButton>
      </div>

      <GoogleOption busy={busy} />

      <p className="mt-5 text-center text-sm" style={{ color: AUTH.text2 }}>
        New here? <AuthLink onClick={onSwitch} disabled={busy}>Create an account</AuthLink>
      </p>

      <div className="mt-5 border-t pt-5 text-center" style={{ borderColor: AUTH.border }}>
        <AuthLink onClick={useAccountSwitcher} disabled={busy}>
          Running this on a trusted LAN? Pick an account instead
        </AuthLink>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Creating an account                                                 */
/* ------------------------------------------------------------------ */

function SignUpForm({ onSwitch }: { onSwitch: () => void }) {
  const { busy, error, signup, clearError } = useAuth();

  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  const set = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
    clearError();
  };

  /**
   * Told while typing rather than on submit. A mismatch the person can already
   * see is not worth a round trip, and it stays quiet until the second box has
   * something in it so it does not accuse anyone mid-word.
   */
  const mismatch = !!form.confirmPassword && form.password !== form.confirmPassword;
  const tooShort = !!form.password && form.password.length < 6;

  const ready =
    form.username.trim().length >= 3 &&
    /^\S+@\S+\.\S+$/.test(form.email.trim()) &&
    form.password.length >= 6 &&
    form.password === form.confirmPassword;

  return (
    <form
      onSubmit={(event) => { event.preventDefault(); signup(form); }}
    >
      <h2 className="text-2xl font-black" style={{ color: AUTH.text }}>Create your account</h2>
      <p className="mt-1 text-sm" style={{ color: AUTH.text2 }}>
        You'll choose what you're here for on the next screen.
      </p>

      <div className="mt-6">
        <AuthLabel htmlFor="username">Username</AuthLabel>
        <AuthInput
          id="username"
          ref={first}
          value={form.username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          onChange={set("username")}
        />
        <p className="mt-1.5 text-xs" style={{ color: AUTH.text2 }}>
          At least 3 characters. Letters, numbers, dots, dashes and underscores.
        </p>
      </div>

      <div className="mt-4">
        <AuthLabel htmlFor="email">Email address</AuthLabel>
        <AuthInput
          id="email"
          type="email"
          value={form.email}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          onChange={set("email")}
        />
      </div>

      <div className="mt-4">
        <AuthLabel htmlFor="new-password">Password</AuthLabel>
        <PasswordInput
          id="new-password"
          value={form.password}
          autoComplete="new-password"
          onChange={set("password")}
        />
        {tooShort && (
          <p className="mt-1.5 text-xs font-semibold text-destructive">
            That's under 6 characters.
          </p>
        )}
      </div>

      <div className="mt-4">
        <AuthLabel htmlFor="confirm-password">Confirm password</AuthLabel>
        <PasswordInput
          id="confirm-password"
          value={form.confirmPassword}
          autoComplete="new-password"
          onChange={set("confirmPassword")}
        />
        {mismatch && (
          <p className="mt-1.5 text-xs font-semibold text-destructive">
            Those two passwords don't match.
          </p>
        )}
        <FieldError>{error}</FieldError>
      </div>

      <div className="mt-6">
        <AuthButton type="submit" disabled={busy || !ready}>
          {busy ? <Spinner label="Creating your account…" /> : "Create account"}
        </AuthButton>
      </div>

      <GoogleOption busy={busy} />

      <p className="mt-5 text-center text-sm" style={{ color: AUTH.text2 }}>
        Already have one? <AuthLink onClick={onSwitch} disabled={busy}>Sign in</AuthLink>
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Bits                                                                */
/* ------------------------------------------------------------------ */

/**
 * The other way in.
 *
 * Renders nothing at all unless the server said Google is configured, because
 * the client id lives in server/.env and a button with nothing behind it is
 * worse than no button. It sits under both forms on purpose: signing in and
 * signing up are the same act through Google — the server creates the account
 * if the email is new, and either way the person lands on the role screen.
 */
function GoogleOption({ busy }: { busy: boolean }) {
  const { googleClientId, signInWithGoogle } = useAuth();
  if (!googleClientId) return null;

  return (
    <div className="mt-6">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1" style={{ background: AUTH.border }} />
        <span className="text-xs font-bold uppercase tracking-widest" style={{ color: AUTH.text2 }}>
          or
        </span>
        <span className="h-px flex-1" style={{ background: AUTH.border }} />
      </div>

      <div className="mt-5">
        <GoogleButton
          clientId={googleClientId}
          disabled={busy}
          onCredential={signInWithGoogle}
        />
      </div>
    </div>
  );
}


/**
 * A password box you can look inside.
 *
 * Typing a password blind on a phone is how people end up locked out of an
 * account they just made, which is the one moment a mistype costs the most.
 */
function PasswordInput({
  id, value, autoComplete, onChange,
}: {
  id: string;
  value: string;
  autoComplete?: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const [shown, setShown] = useState(false);

  return (
    <div className="relative">
      <AuthInput
        id={id}
        type={shown ? "text" : "password"}
        value={value}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        onChange={onChange}
        className="pr-12"
      />
      <button
        type="button"
        onClick={() => setShown((prev) => !prev)}
        aria-label={shown ? "Hide password" : "Show password"}
        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 transition-opacity hover:opacity-70"
        style={{ color: AUTH.text2 }}
      >
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <span className="flex items-center justify-center gap-2">
      <Loader2 className="h-5 w-5 animate-spin" />
      {label}
    </span>
  );
}

function ServerDown() {
  return (
    <div className="mb-4 flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/[0.07] p-4">
      <ServerCrash className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
      <p className="text-sm font-semibold text-destructive">
        Can't reach the server. Start it with <code>npm run dev</code> and try again.
      </p>
    </div>
  );
}
