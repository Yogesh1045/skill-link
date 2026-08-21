import { useEffect, useRef, useState } from "react";
import { Loader2, MailCheck, ServerCrash, ShieldCheck } from "lucide-react";
import { useAuth } from "@/auth/AuthStore";
import { AUTH, AuthShell, AuthButton, AuthInput, AuthLabel, AuthLink, FieldError } from "./AuthShell";

/**
 * Signing in with a one-time code.
 *
 * Two phases in one screen: the identifier, then the six digits. Which channel
 * carried the code is the server's business — this only reports what it said.
 *
 * Registration is deliberately absent. A verified number with no account here
 * ends at a message pointing to the phone app, because the website has nowhere
 * to collect a username or a password.
 */
export default function SignIn() {
  const {
    serverReachable, busy, error, challenge,
    sendOtp, submitOtp, restartSignIn, useAccountSwitcher,
  } = useAuth();

  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");

  if (!serverReachable) return <ServerDown />;

  return (
    <AuthShell>
      {challenge ? (
        <CodeStep
          code={code}
          setCode={setCode}
          busy={busy}
          error={error}
          onSubmit={() => submitOtp(code)}
          onBack={() => { setCode(""); restartSignIn(); }}
        />
      ) : (
        <IdentifierStep
          identifier={identifier}
          setIdentifier={setIdentifier}
          busy={busy}
          error={error}
          onSubmit={() => sendOtp(identifier)}
          onSwitcher={useAccountSwitcher}
        />
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/* Phase 1 — who are you                                               */
/* ------------------------------------------------------------------ */

function IdentifierStep({
  identifier, setIdentifier, busy, error, onSubmit, onSwitcher,
}: {
  identifier: string;
  setIdentifier: (next: string) => void;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  onSwitcher: () => void;
}) {
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); onSubmit(); }}
    >
      <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>
        Sign in
      </h2>
      <p className="mt-1.5 text-sm" style={{ color: AUTH.text2 }}>
        We'll send a six-digit code. No password to remember.
      </p>

      <div className="mt-6">
        <AuthLabel htmlFor="identifier">Mobile number or email</AuthLabel>
        <AuthInput
          id="identifier"
          name="identifier"
          autoFocus
          autoComplete="username"
          inputMode="text"
          placeholder="9876543210 or you@example.com"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
        />
        <FieldError>{error}</FieldError>
        <p className="mt-2 text-xs" style={{ color: AUTH.text2 }}>
          An email only works if it is already on your account. A mobile number
          always works.
        </p>
      </div>

      <div className="mt-6">
        <AuthButton type="submit" disabled={busy || !identifier.trim()}>
          {busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "Send the code"}
        </AuthButton>
      </div>

      <div className="mt-6 border-t pt-5 text-center" style={{ borderColor: AUTH.border }}>
        <AuthLink onClick={onSwitcher} disabled={busy}>
          Running this on a trusted LAN? Pick an account instead
        </AuthLink>
        <p className="mt-1.5 text-xs" style={{ color: AUTH.text2 }}>
          That route asks for no proof at all — anyone who can reach this server
          can open any account on it.
        </p>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Phase 2 — the six digits                                            */
/* ------------------------------------------------------------------ */

function CodeStep({
  code, setCode, busy, error, onSubmit, onBack,
}: {
  code: string;
  setCode: (next: string) => void;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const { challenge, sendOtp } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [resent, setResent] = useState(false);

  // The boxes are decoration over one real input; focus has to land there or
  // typing goes nowhere.
  useEffect(() => { inputRef.current?.focus(); }, []);

  // Six digits is the whole form — waiting for a button press after the last
  // one is a keystroke nobody wants to make.
  useEffect(() => {
    if (code.length === 6 && !busy) onSubmit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  if (!challenge) return null;

  const sentTo = challenge.sentByEmail && challenge.emailMasked
    ? challenge.emailMasked
    : `+91 ${challenge.phoneMasked}`;

  return (
    <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>
        Enter the code
      </h2>
      <p className="mt-1.5 text-sm" style={{ color: AUTH.text2 }}>
        Sent to <span className="font-semibold" style={{ color: AUTH.text }}>{sentTo}</span>.
      </p>

      {/* Six boxes over one input. */}
      <div className="relative mt-6">
        <div
          className="flex overflow-hidden rounded-2xl"
          style={{ background: AUTH.input, border: `1.5px solid ${AUTH.border}` }}
        >
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div
              key={index}
              className="flex h-14 flex-1 items-center justify-center text-2xl font-extrabold"
              style={{
                color: AUTH.text,
                borderRight: index === 5 ? "none" : `1px solid ${AUTH.border}`,
                background: code.length === index ? `${AUTH.primary}14` : "transparent",
              }}
            >
              {code[index] ?? ""}
            </div>
          ))}
        </div>

        <input
          ref={inputRef}
          className="absolute inset-0 h-full w-full cursor-default opacity-[0.01]"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          aria-label="Six-digit code"
        />
      </div>

      <FieldError>{error}</FieldError>

      {/* Only ever set while nothing is actually delivering the code. */}
      {challenge.devCode && (
        <div
          className="mt-4 flex items-start gap-2.5 rounded-2xl p-3.5"
          style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}
        >
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "#B45309" }} />
          <div className="text-xs leading-relaxed" style={{ color: "#92400E" }}>
            <p>{challenge.delivery}</p>
            <p className="mt-1">
              Your code is{" "}
              <span className="font-mono text-sm font-bold tracking-widest">
                {challenge.devCode}
              </span>
            </p>
          </div>
        </div>
      )}

      <div className="mt-6">
        <AuthButton type="submit" disabled={busy || code.length < 6}>
          {busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "Verify"}
        </AuthButton>
      </div>

      <div className="mt-5 flex items-center justify-between">
        <AuthLink onClick={onBack} disabled={busy}>
          Use a different number
        </AuthLink>
        <AuthLink
          disabled={busy || resent}
          onClick={async () => {
            const target = challenge.phone ?? challenge.phoneMasked;
            const ok = await sendOtp(target);
            if (ok) { setCode(""); setResent(true); }
          }}
        >
          {resent ? "Code resent" : "Resend"}
        </AuthLink>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */

function ServerDown() {
  return (
    <AuthShell>
      <div className="flex flex-col items-center text-center">
        <div
          className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
          style={{ background: "#FEF2F2" }}
        >
          <ServerCrash className="h-7 w-7" style={{ color: "#DC2626" }} />
        </div>
        <h2 className="text-lg font-bold" style={{ color: AUTH.text }}>
          The server isn't answering
        </h2>
        <p className="mt-2 text-sm" style={{ color: AUTH.text2 }}>
          Nothing can be sent until it is running. Start it with{" "}
          <span className="font-mono text-xs font-semibold">npm start</span> on
          the laptop, then reload this page.
        </p>
        <div className="mt-5 flex items-center gap-1.5 text-xs" style={{ color: AUTH.text2 }}>
          <ShieldCheck className="h-3.5 w-3.5" />
          Your session is kept — you won't be signed out by this.
        </div>
      </div>
    </AuthShell>
  );
}
