import {
  createContext, useContext, useState, useCallback, useEffect, type ReactNode,
} from "react";
import { api, ApiError, getToken, setToken, type SwitchableAccount } from "@/lib/api";
import { connectSocket, disconnectSocket, on } from "@/lib/socket";
import type { Account, Role } from "@/lib/types";

/* ==================================================================
   Auth state machine, backed by the real server.

   choose → role → [provider_details → pending] → ready

   The website has no login page. It lists the accounts on the server and you
   pick one; the server mints a session for it without asking for proof.
   Signing in properly — phone, OTP, one number one account — still exists, but
   it now lives only in the phone app.

   Everything past the first step is unchanged: the role gate, admin approval
   for anyone who wants to accept work, and the session token that every API
   call and the socket ride on.
   ================================================================== */

export type AuthStep =
  | "connecting"
  | "choose"
  | "role"
  | "provider_details"
  | "pending"
  | "rejected"
  | "banned"
  | "ready";

export interface ProviderProfile {
  fullName: string;
  qualification: string;
  aadhaar: string;
  skills: string[];
  interests: string[];
  experience: string;
  headline?: string;
  bio?: string;
  hourlyRate?: number;
  linkedin?: string;
  instagram?: string;
  facebook?: string;
  website?: string;
  licences?: File[];
  licenceTitles?: string[];
}

/** Where an account sits in the funnel, derived rather than stored twice. */
function stepFor(account: Account | null): AuthStep {
  if (!account) return "choose";
  if (account.banned) return "banned";
  if (!account.role) return "role";
  // An admin who also signs up to accept work must never be parked on the
  // "waiting for approval" screen — that screen's only exit is the console
  // they'd be locked out of.
  if (account.isAdmin) return "ready";
  const status = account.verification?.status ?? "not_required";
  if (account.role === "poster" || status === "not_required" || status === "approved") return "ready";
  if (status === "pending") return "pending";
  if (status === "rejected") return "rejected";
  return "provider_details";
}

interface AuthContextValue {
  step: AuthStep;
  account: Account | null;
  /** Whatever last went wrong, in a sentence worth showing. */
  error: string | null;
  serverReachable: boolean;
  busy: boolean;
  isAuthenticated: boolean;

  /** Everyone on this server, for the switcher to offer. */
  listAccounts: () => Promise<SwitchableAccount[]>;
  /** Becomes that account. No credential is asked for — there isn't one. */
  signInAs: (userId: string) => Promise<boolean>;
  chooseRole: (role: Role) => Promise<void>;
  submitProviderProfile: (profile: ProviderProfile) => Promise<boolean>;
  refresh: () => Promise<void>;
  shareLocation: () => Promise<LocationResult>;
  setManualLocation: (input: { lat: number; lng: number; label?: string }) => Promise<boolean>;
  /** True when the browser will refuse GPS outright (plain HTTP on a LAN IP). */
  geolocationBlocked: boolean;
  logout: () => Promise<void>;
}

/**
 * Deliberately not a discriminated union: this project compiles with
 * `strict: false`, and without strictNullChecks TypeScript won't narrow one on a
 * boolean discriminant. A flat shape with an always-present `message` is honest
 * about that and reads the same at every call site.
 */
export interface LocationResult {
  ok: boolean;
  /** Empty string when `ok` — otherwise something worth showing the user. */
  message: string;
  reason?: "insecure" | "denied" | "unavailable" | "timeout" | "failed";
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [step, setStep] = useState<AuthStep>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [serverReachable, setServerReachable] = useState(true);
  const [busy, setBusy] = useState(false);

  const adopt = useCallback((next: Account) => {
    setAccount(next);
    setStep(stepFor(next));
  }, []);

  /* ---- Boot: resume the stored session if there is one ---- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = getToken();
      if (!stored) {
        // Still worth checking the server is up, so the switcher can say so.
        try { await api.health(); } catch { if (!cancelled) setServerReachable(false); }
        if (!cancelled) setStep("choose");
        return;
      }
      try {
        const { user } = await api.auth.me();
        if (cancelled) return;
        adopt(user);
      } catch (err) {
        if (cancelled) return;
        // Only a rejected session is worth throwing away. If the server is
        // simply down or the Wi-Fi dropped, keep the token — otherwise a
        // restart on the laptop silently signs everyone out.
        if (err instanceof ApiError && err.status === 0) {
          setServerReachable(false);
        } else {
          setToken(null);
        }
        setStep("choose");
      }
    })();
    return () => { cancelled = true; };
  }, [adopt]);

  /* ---- Keep the socket bound to the current session ---- */

  useEffect(() => {
    const stored = getToken();
    if (!account || !stored) {
      disconnectSocket();
      return;
    }
    connectSocket(stored);

    // The admin approving this account should move the waiting screen along
    // without the user reloading anything.
    const offDecided = on<{ user: Account }>("verification:decided", ({ user }) => adopt(user));
    const offBanned = on<{ reason: string }>("account:banned", () => {
      setAccount((prev) => (prev ? { ...prev, banned: true } : prev));
      setStep("banned");
    });
    const offUser = on("user:update", () => {
      api.auth.me().then(({ user }) => adopt(user)).catch(() => {});
    });

    return () => { offDecided(); offBanned(); offUser(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id, adopt]);

  /* ---- Steps ---- */

  const listAccounts = useCallback(async () => {
    try {
      const { accounts } = await api.auth.accounts();
      setServerReachable(true);
      return accounts;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) setServerReachable(false);
      throw err;
    }
  }, []);

  const signInAs = useCallback(async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api.auth.signInAs(userId);
      setToken(token);
      setServerReachable(true);
      adopt(user);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open that account.");
      if (err instanceof ApiError && err.status === 0) setServerReachable(false);
      return false;
    } finally {
      setBusy(false);
    }
  }, [adopt]);

  const chooseRole = useCallback(async (role: Role) => {
    setBusy(true);
    try {
      const { user } = await api.auth.setRole(role);
      adopt(user);
    } finally {
      setBusy(false);
    }
  }, [adopt]);

  const submitProviderProfile = useCallback(async (profile: ProviderProfile) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("fullName", profile.fullName);
      form.set("qualification", profile.qualification);
      form.set("aadhaar", profile.aadhaar);
      form.set("skills", JSON.stringify(profile.skills));
      form.set("interests", JSON.stringify(profile.interests));
      form.set("experience", profile.experience ?? "");
      if (profile.headline) form.set("headline", profile.headline);
      if (profile.bio) form.set("bio", profile.bio);
      if (profile.hourlyRate) form.set("hourlyRate", String(profile.hourlyRate));
      for (const key of ["linkedin", "instagram", "facebook", "website"] as const) {
        if (profile[key]) form.set(key, profile[key] as string);
      }
      if (profile.licenceTitles?.length) form.set("licenceTitles", JSON.stringify(profile.licenceTitles));
      for (const file of profile.licences ?? []) form.append("licences", file);

      const { user } = await api.auth.submitVerification(form);
      adopt(user);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't submit your details.");
      return false;
    } finally {
      setBusy(false);
    }
  }, [adopt]);

  const refresh = useCallback(async () => {
    try {
      const { user } = await api.auth.me();
      adopt(user);
    } catch { /* a failed refresh just leaves the current view alone */ }
  }, [adopt]);

  /**
   * Asks the browser for a fix and hands it to the server. Everything about the
   * 3 km rule depends on this, so the app nudges for it rather than assuming.
   *
   * Browsers only expose geolocation on a secure context. Opening the app on
   * this laptop (localhost) counts as secure; opening it on a phone over
   * http://192.168.x.x does not, and the API is missing entirely rather than
   * prompting — so that case is detected up front and answered with the manual
   * entry path instead of a permission dialog that will never appear.
   */
  const shareLocation = useCallback(async (): Promise<LocationResult> => {
    if (!window.isSecureContext || !("geolocation" in navigator)) {
      return {
        ok: false,
        reason: "insecure",
        message:
          "Your browser only gives out GPS over https or on localhost. On this address you'll need to set your location manually — or use the phone app, which has full GPS.",
      };
    }

    return new Promise<LocationResult>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          try {
            const { user } = await api.auth.setLocation({
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            });
            adopt(user);
            resolve({ ok: true, message: "" });
          } catch (err) {
            resolve({
              ok: false,
              reason: "failed",
              message: err instanceof Error ? err.message : "Couldn't save your location.",
            });
          }
        },
        (error) => {
          const map = {
            [error.PERMISSION_DENIED]: {
              reason: "denied" as const,
              message:
                "Location permission was refused. Allow it for this site in your browser, and check Windows location services are on.",
            },
            [error.POSITION_UNAVAILABLE]: {
              reason: "unavailable" as const,
              message:
                "Your device couldn't get a fix. Turn on Windows location services, or set your location manually.",
            },
            [error.TIMEOUT]: {
              reason: "timeout" as const,
              message: "Getting a fix took too long. Try again, or set your location manually.",
            },
          };
          resolve({ ok: false, ...(map[error.code] ?? { reason: "failed" as const, message: error.message }) });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
      );
    });
  }, [adopt]);

  /**
   * The escape hatch when the browser won't hand over GPS. Coordinates go to
   * the server exactly as a real fix would, so the 3 km maths is unchanged.
   */
  const setManualLocation = useCallback(
    async (input: { lat: number; lng: number; label?: string }) => {
      try {
        const { user } = await api.auth.setLocation(input);
        adopt(user);
        return true;
      } catch {
        return false;
      }
    },
    [adopt],
  );

  const logout = useCallback(async () => {
    try { await api.auth.logout(); } catch { /* the local session goes either way */ }
    disconnectSocket();
    setToken(null);
    setAccount(null);
    setError(null);
    setStep("choose");
  }, []);

  const value: AuthContextValue = {
    step, account, error, serverReachable, busy,
    isAuthenticated: step === "ready",
    geolocationBlocked: typeof window !== "undefined" && !window.isSecureContext,
    listAccounts, signInAs,
    chooseRole, submitProviderProfile, refresh, shareLocation, setManualLocation, logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an <AuthProvider>");
  return ctx;
}

export type { Account, Role };
