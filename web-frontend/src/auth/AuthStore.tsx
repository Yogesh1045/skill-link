import {
  createContext, useContext, useState, useCallback, useEffect, type ReactNode,
} from "react";
import {
  api, ApiError, getToken, setToken,
  type SwitchableAccount, type AuthProviders,
} from "@/lib/api";
import { connectSocket, disconnectSocket, on } from "@/lib/socket";
import type { Account, Role } from "@/lib/types";

/* ==================================================================
   Auth state machine, backed by the real server.

   signin → role → [provider_details → pending] → ready

   Signing in means a one-time code, the same gate the phone app goes through:
   type a mobile number or an email already on an account, then the six digits
   the server sent. Creating an account still happens only in the phone app —
   this surface has no way to collect a username or a password.

   The credential-free account switcher is still reachable from the sign-in
   screen, because on a trusted LAN it is genuinely the faster way to hop
   between a poster and an acceptor. It carries the same warning it always did.

   Everything past the first step is unchanged: the role gate, admin approval
   for anyone who wants to accept work, and the session token that every API
   call and the socket ride on.
   ================================================================== */

export type AuthStep =
  | "connecting"
  | "signin"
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
  if (!account) return "signin";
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

  /** Signs in with a username, email or phone number plus a password. */
  login: (identifier: string, password: string) => Promise<boolean>;
  /** Creates an account and signs straight into it. */
  signup: (input: {
    username: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) => Promise<boolean>;
  /** Clears whatever the last attempt complained about. */
  clearError: () => void;
  /** Shows the LAN account switcher instead of the sign-in form. */
  useAccountSwitcher: () => void;

  /**
   * The Google client id this server is configured with, or null when Google
   * sign-in is switched off. The button renders only when this is set.
   */
  googleClientId: string | null;
  /** Trades a Google ID token for a session, creating the account if needed. */
  signInWithGoogle: (credential: string) => Promise<boolean>;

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

/**
 * Whether GPS can be asked for. A secure context (https or localhost), or the
 * Expo phone app, which answers navigator.geolocation from the phone's own GPS
 * even though the page itself is on plain http.
 */
const canUseGps = () =>
  typeof window !== "undefined" &&
  (window.isSecureContext || Boolean((window as { __skilllinkNativeGps?: boolean }).__skilllinkNativeGps));

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [step, setStep] = useState<AuthStep>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [serverReachable, setServerReachable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);

  const adopt = useCallback((next: Account) => {
    setAccount(next);
    setStep(stepFor(next));
  }, []);

  /* ---- Boot: what can this server actually offer? ---- */

  /**
   * Asked once, before anything is rendered. The client id lives in the
   * server's .env, so a "Sign in with Google" button drawn before this answers
   * would be a button that might have nothing behind it.
   */
  useEffect(() => {
    let cancelled = false;
    api.auth
      .providers()
      .then((p: AuthProviders) => {
        if (!cancelled) setGoogleClientId(p.google.enabled ? p.google.clientId : null);
      })
      .catch(() => { /* no Google, no button — the code flow is unaffected */ });
    return () => { cancelled = true; };
  }, []);

  /* ---- Boot: resume the stored session if there is one ---- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = getToken();
      if (!stored) {
        // Still worth checking the server is up, so the switcher can say so.
        try { await api.health(); } catch { if (!cancelled) setServerReachable(false); }
        if (!cancelled) setStep("signin");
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
        setStep("signin");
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

  /* ---- Signing in with a one-time code ---- */

  /**
   * Signing in. The server works out whether the identifier is a username, an
   * email address or a phone number, so this does not have to care which.
   */
  const login = useCallback(async (identifier: string, password: string) => {
    const who = identifier.trim();
    if (!who || !password) {
      setError("Enter your username and password.");
      return false;
    }

    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api.auth.login(who, password);
      setToken(token);
      setServerReachable(true);
      adopt(user);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
      if (err instanceof ApiError && err.status === 0) setServerReachable(false);
      return false;
    } finally {
      setBusy(false);
    }
  }, [adopt]);

  /**
   * Creating an account. The two passwords are compared here as well as on the
   * server — catching it in the browser means the person is told before a round
   * trip, and the server check is the one that cannot be skipped.
   *
   * A new account has no role yet, so `adopt` lands it on the role screen and
   * the rest of onboarding follows exactly as it does for every other door in.
   */
  const signup = useCallback(async (input: {
    username: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) => {
    if (input.password !== input.confirmPassword) {
      setError("Those two passwords don't match.");
      return false;
    }

    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api.auth.signup(input);
      setToken(token);
      setServerReachable(true);
      adopt(user);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account.");
      if (err instanceof ApiError && err.status === 0) setServerReachable(false);
      return false;
    } finally {
      setBusy(false);
    }
  }, [adopt]);

  /**
   * Google has already established who this is; the server only has to agree.
   * A brand new Google account lands on the role screen exactly like any other
   * new account, so there is no separate signup path to keep in step.
   */
  const signInWithGoogle = useCallback(async (credential: string) => {
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api.auth.google(credential);
      setToken(token);
      setServerReachable(true);
        adopt(user);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in didn't work.");
      if (err instanceof ApiError && err.status === 0) setServerReachable(false);
      return false;
    } finally {
      setBusy(false);
    }
  }, [adopt]);

  const clearError = useCallback(() => setError(null), []);

  const useAccountSwitcher = useCallback(() => {
    setError(null);
    setStep("choose");
  }, []);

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
    if (!canUseGps() || !("geolocation" in navigator)) {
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
    setStep("signin");
  }, []);

  const value: AuthContextValue = {
    step, account, error, serverReachable, busy,
    isAuthenticated: step === "ready",
    geolocationBlocked: typeof window !== "undefined" && !canUseGps(),
    googleClientId, signInWithGoogle,
    login, signup, clearError, useAccountSwitcher,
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
