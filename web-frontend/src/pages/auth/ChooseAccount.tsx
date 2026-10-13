import { useEffect, useState } from "react";
import { Loader2, ServerCrash, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/auth/AuthStore";
import type { SwitchableAccount } from "@/lib/api";
import { AUTH, AuthShell, AuthButton, FieldError } from "./AuthShell";

/**
 * What stands where the login page used to.
 *
 * There is no sign-in on the website any more: the server lists the accounts it
 * holds and hands out a session for whichever one is picked, no code and no
 * password. Proving who you are still happens — but only in the phone app,
 * which kept the OTP flow.
 */
export default function ChooseAccount() {
  const { serverReachable, busy, error, listAccounts, signInAs } = useAuth();

  const [accounts, setAccounts] = useState<SwitchableAccount[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listAccounts()
      .then((list) => { if (!cancelled) setAccounts(list); })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : "Couldn't load the accounts.");
        setAccounts([]);
      });
    return () => { cancelled = true; };
  }, [listAccounts]);

  if (!serverReachable) return <ServerDown />;

  const pick = async (id: string) => {
    setOpening(id);
    const ok = await signInAs(id);
    if (!ok) setOpening(null);
  };

  return (
    <AuthShell>
      <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>
        Who are you signing in as?
      </h2>
      <p className="mt-1.5 text-sm" style={{ color: AUTH.text2 }}>
        Pick an account on this server. No code, no password.
      </p>

      <div className="mt-6 space-y-2.5">
        {accounts === null && (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin" style={{ color: AUTH.primary }} />
          </div>
        )}

        {accounts?.length === 0 && !loadError && (
          <p className="py-8 text-center text-sm" style={{ color: AUTH.text2 }}>
            There are no accounts on this server yet. Create the first one in the
            phone app — it becomes the admin.
          </p>
        )}

        {accounts?.map((entry) => (
          <AccountRow
            key={entry.id}
            account={entry}
            busy={busy}
            opening={opening === entry.id}
            onPick={() => pick(entry.id)}
          />
        ))}
      </div>

      <FieldError>{loadError ?? error}</FieldError>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */

function AccountRow({
  account,
  busy,
  opening,
  onPick,
}: {
  account: SwitchableAccount;
  busy: boolean;
  opening: boolean;
  onPick: () => void;
}) {
  const roleLabel =
    account.role === "both"
      ? "Posts and accepts"
      : account.role === "poster"
        ? "Posts tasks"
        : account.role === "acceptor"
          ? "Accepts tasks"
          : "No role yet";

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={busy || account.banned}
      className={
        "flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left transition-all duration-200 " +
        "hover:-translate-y-0.5 active:scale-[0.99] " +
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
      }
      style={{ background: AUTH.input, border: `1px solid ${AUTH.border}` }}
    >
      {account.avatarUrl ? (
        <img
          src={account.avatarUrl}
          alt=""
          className="h-11 w-11 shrink-0 rounded-full object-cover"
        />
      ) : (
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--gradient-brand)", color: "hsl(var(--primary-foreground))" }}
        >
          <UserRound className="h-5 w-5" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-bold" style={{ color: AUTH.text }}>
            {account.name}
          </span>
          {account.isAdmin && (
            <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: AUTH.primary }} />
          )}
        </div>
        <span className="block truncate text-sm" style={{ color: AUTH.text2 }}>
          @{account.username} · {account.banned ? "Banned" : roleLabel}
        </span>
      </div>

      {opening && (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: AUTH.primary }} />
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */

function ServerDown() {
  return (
    <AuthShell>
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <ServerCrash className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-bold" style={{ color: AUTH.text }}>Can't reach the server</h2>
        <p className="mt-2 text-sm" style={{ color: AUTH.text2 }}>
          SKILL LINK runs on a laptop on this network. Start it with{" "}
          <code className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-xs">npm run server</code>{" "}
          and make sure this device is on the same Wi-Fi.
        </p>
        <div className="mt-6">
          <AuthButton onClick={() => window.location.reload()}>Try again</AuthButton>
        </div>
      </div>
    </AuthShell>
  );
}
