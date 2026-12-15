/**
 * The one place the web app talks to the server.
 *
 * Everything goes through `request`, which attaches the session token, turns a
 * non-2xx response into a thrown `ApiError` carrying the server's own sentence,
 * and hands back parsed JSON. Pages therefore only ever handle real data or a
 * message worth showing the user.
 */
import { API_URL, STORAGE_KEY } from "./config";
import type {
  Account, AppNotification, Conversation, Message, PublicUser, Report,
  Review, Task, TaskApplication, Team, WalletTransaction,
} from "./types";

export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown>;
  constructor(message: string, status: number, payload: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

/* ------------------------------------------------------------------ */
/* Token                                                               */
/* ------------------------------------------------------------------ */

let token: string | null = localStorage.getItem(STORAGE_KEY);

export const getToken = () => token;

export function setToken(next: string | null) {
  token = next;
  if (next) localStorage.setItem(STORAGE_KEY, next);
  else localStorage.removeItem(STORAGE_KEY);
}

/* ------------------------------------------------------------------ */
/* Core request                                                        */
/* ------------------------------------------------------------------ */

type Body = Record<string, unknown> | FormData | undefined;

async function request<T>(method: string, path: string, body?: Body): Promise<T> {
  const isForm = body instanceof FormData;

  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers: {
        ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // A dead fetch on a LAN app almost always means the server isn't running,
    // so say that rather than "Failed to fetch".
    throw new ApiError(
      "Can't reach the SKILL LINK server. Make sure it's running on this network.",
      0,
    );
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    // A dead session should log you out rather than loop on 401s.
    if (response.status === 401) setToken(null);
    throw new ApiError(payload.error ?? `Request failed (${response.status})`, response.status, payload);
  }
  return payload as T;
}

const get = <T,>(path: string) => request<T>("GET", path);
const post = <T,>(path: string, body?: Body) => request<T>("POST", path, body);
const put = <T,>(path: string, body?: Body) => request<T>("PUT", path, body);
const patch = <T,>(path: string, body?: Body) => request<T>("PATCH", path, body);
const del = <T,>(path: string) => request<T>("DELETE", path);

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

/** One row on the account switcher that stands in for the old login page. */
export interface SwitchableAccount {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
  role: "poster" | "acceptor" | "both" | null;
  isAdmin: boolean;
  banned: boolean;
}

/** What `/auth/providers` says this server can offer on the sign-in screen. */
export interface AuthProviders {
  google: { enabled: boolean; clientId: string | null };
}

export const api = {
  health: () => get<{ ok: boolean; users: number; tasks: number; online: number }>("/health"),

  auth: {
    /**
     * Signs in with a password. `identifier` is whatever the person typed —
     * the server accepts a username, an email address or a phone number and
     * works out which it is, so this screen does not have to guess.
     */
    login: (identifier: string, password: string) =>
      post<{ token: string; user: Account }>("/auth/login", {
        identifier,
        password,
        device: navigator.userAgent,
      }),

    /**
     * Creates an account outright — no code, nothing to verify first. The
     * username and password ARE the account.
     *
     * `confirmPassword` is sent as well as checked in the form. The browser
     * catches a mistype first, but the server is the part that cannot be
     * skipped, and an account whose owner mistyped the password is an account
     * nobody can open.
     */
    signup: (input: {
      username: string;
      email: string;
      password: string;
      confirmPassword: string;
      name?: string;
    }) =>
      post<{ token: string; user: Account }>("/auth/signup", {
        ...input,
        device: navigator.userAgent,
      }),

    /** Which sign-in options this server actually has configured. */
    providers: () => get<AuthProviders>("/auth/providers"),

    /**
     * Hands Google's signed ID token to the server, which verifies it against
     * Google's public keys and answers with a session. `created` is true when
     * this was the account's first sign-in.
     */
    google: (credential: string) =>
      post<{ token: string; user: Account; created: boolean }>("/auth/google", {
        credential,
        device: navigator.userAgent,
      }),

    /** Every account on this server, for the switcher to list. */
    accounts: () => get<{ accounts: SwitchableAccount[] }>("/auth/accounts"),

    /** Becomes that account. There is no credential to present — see the server. */
    signInAs: (userId: string) =>
      post<{ token: string; user: Account }>("/auth/session", {
        userId,
        device: navigator.userAgent,
      }),

    me: () => get<{ user: Account }>("/auth/me"),
    logout: () => post<{ ok: true }>("/auth/logout"),

    setRole: (role: "poster" | "acceptor" | "both") =>
      post<{ user: Account }>("/auth/role", { role }),

    submitVerification: (form: FormData) => post<{ user: Account }>("/auth/verification", form),

    setLocation: (input: { lat: number; lng: number; label?: string } | { share: false }) =>
      post<{ user: Account }>("/auth/location", input as Record<string, unknown>),
  },

  /* ---------------------------------------------------------------- */
  /* Tasks                                                             */
  /* ---------------------------------------------------------------- */

  tasks: {
    feed: (radius?: number) =>
      get<{
        tasks: Task[];
        radius: number;
        needsLocation: boolean;
        message?: string;
        nearestKm: number | null;
        ownOpenCount: number;
      }>(
        `/tasks/feed${radius ? `?radius=${radius}` : ""}`,
      ),
    mine: () => get<{ tasks: Task[] }>("/tasks/mine"),
    assigned: () => get<{ tasks: Task[] }>("/tasks/assigned"),
    applied: () => get<{ tasks: Task[] }>("/tasks/applied"),
    one: (id: string) => get<{ task: Task }>(`/tasks/${id}`),

    create: (input: Record<string, unknown>) => post<{ task: Task }>("/tasks", input),
    update: (id: string, patchBody: Record<string, unknown>) =>
      patch<{ task: Task }>(`/tasks/${id}`, patchBody),
    remove: (id: string) => del<{ ok: true }>(`/tasks/${id}`),

    apply: (id: string, input: { message?: string; quote?: number }) =>
      post<{ application: TaskApplication }>(`/tasks/${id}/apply`, input),
    decide: (taskId: string, appId: string, decision: "accept" | "decline") =>
      post<{ application: TaskApplication; task?: Task }>(
        `/tasks/${taskId}/applications/${appId}/${decision}`,
      ),

    // The progress status bar
    setMilestones: (id: string, milestones: Record<string, unknown>[]) =>
      put<{ task: Task }>(`/tasks/${id}/milestones`, { milestones }),
    agreeMilestones: (id: string) => post<{ task: Task }>(`/tasks/${id}/milestones/agree`),
    requestAmend: (id: string, milestoneId: string, input: { note: string; suggestedHours?: number }) =>
      post<{ task: Task }>(`/tasks/${id}/milestones/${milestoneId}/amend`, input),
    submitProof: (id: string, milestoneId: string, form: FormData) =>
      post<{ task: Task }>(`/tasks/${id}/milestones/${milestoneId}/submit`, form),
    approveMilestone: (id: string, milestoneId: string) =>
      post<{ task: Task }>(`/tasks/${id}/milestones/${milestoneId}/approve`),
    rejectMilestone: (id: string, milestoneId: string, note: string) =>
      post<{ task: Task }>(`/tasks/${id}/milestones/${milestoneId}/reject`, { note }),

    report: (id: string, kind: "too_late" | "scam", reason: string) =>
      post<{ report: Report; effect: { strikes: number } }>(`/tasks/${id}/report`, { kind, reason }),

    fundEscrow: (id: string, amount?: number) =>
      post<{ task: Task; wallet: number }>(`/tasks/${id}/escrow/fund`, { amount }),
    releaseEscrow: (id: string) => post<{ task: Task }>(`/tasks/${id}/escrow/release`),

    review: (id: string, stars: number, comment: string) =>
      post<{ review: Review }>(`/tasks/${id}/review`, { stars, comment }),
  },

  /* ---------------------------------------------------------------- */
  /* Chat                                                              */
  /* ---------------------------------------------------------------- */

  chat: {
    conversations: () => get<{ conversations: Conversation[] }>("/chat/conversations"),
    thread: (id: string) =>
      get<{ conversation: Conversation; messages: Message[] }>(`/chat/conversations/${id}`),
    start: (userId: string, taskId?: string | null) =>
      post<{ conversation: Conversation }>("/chat/conversations", { userId, taskId }),
    send: (id: string, body: string | FormData) =>
      post<{ message: Message }>(
        `/chat/conversations/${id}/messages`,
        typeof body === "string" ? { body } : body,
      ),
    markRead: (id: string) => post<{ ok: true }>(`/chat/conversations/${id}/read`),
  },

  /* ---------------------------------------------------------------- */
  /* People, wallet, teams                                             */
  /* ---------------------------------------------------------------- */

  users: {
    updateMe: (input: Record<string, unknown>) => patch<{ user: Account }>("/users/me", input),
    uploadAvatar: (form: FormData) => post<{ user: Account }>("/users/me/avatar", form),
    addLicences: (form: FormData) => post<{ user: Account }>("/users/me/licences", form),

    nearby: (radius?: number) =>
      get<{ users: PublicUser[]; needsLocation: boolean; radius: number }>(
        `/users/nearby${radius ? `?radius=${radius}` : ""}`,
      ),
    profile: (id: string) =>
      get<{
        user: PublicUser;
        pastTasks: { id: string; title: string; tag: string; budget: number; completedAt: string; role: string }[];
        reviews: Review[];
        activeTaskCount: number;
      }>(`/users/${id}`),

    wallet: () =>
      get<{ balance: number; finesOwed: number; transactions: WalletTransaction[] }>("/users/me/wallet"),
    topUp: (amount: number) => post<{ balance: number }>("/users/me/wallet/topup", { amount }),

    /* ---- Razorpay ---- */

    /**
     * What this server is configured for. `useRealCheckout` is false when no
     * Razorpay keys are set, which is the signal to run the built-in test
     * gateway instead of loading Razorpay's script.
     */
    paymentConfig: () =>
      get<{
        provider: string;
        mode: "dummy" | "test" | "live";
        enabled: boolean;
        keyId: string;
        currency: string;
        useRealCheckout: boolean;
        testCards: { number: string; network: string; outcome: string }[];
      }>("/users/me/wallet/payment-config"),

    createOrder: (amount: number) =>
      post<{
        orderId: string;
        amount: number;
        amountRupees: number;
        currency: string;
        keyId: string;
        mode: "dummy" | "test" | "live";
        useRealCheckout: boolean;
      }>("/users/me/wallet/razorpay/order", { amount }),

    /** Only answers on a server with no real keys. */
    simulatePayment: (orderId: string) =>
      post<{
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }>("/users/me/wallet/razorpay/simulate", { orderId }),

    verifyPayment: (payment: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }) =>
      post<{ balance: number; amount?: number; paymentId?: string; alreadyCredited?: boolean }>(
        "/users/me/wallet/razorpay/verify",
        payment,
      ),
    payFine: () => post<{ balance: number; finesOwed: number }>("/users/me/wallet/pay-fine"),

    notifications: () =>
      get<{ notifications: AppNotification[]; unread: number }>("/users/me/notifications"),
    markNotificationsRead: () => post<{ ok: true }>("/users/me/notifications/read"),

    teams: () => get<{ teams: Team[]; listingFee: number }>("/users/teams/all"),
    createTeam: (form: FormData) => post<{ team: Team; wallet: number }>("/users/teams", form),
    hireTeam: (id: string, message?: string) =>
      post<{ conversationId: string }>(`/users/teams/${id}/hire`, { message }),
  },

  /* ---------------------------------------------------------------- */
  /* Admin                                                             */
  /* ---------------------------------------------------------------- */

  admin: {
    overview: () => get<{ stats: Record<string, number> }>("/admin/overview"),
    verifications: (status: string) =>
      get<{ users: AdminUser[]; counts: Record<string, number> }>(`/admin/verifications?status=${status}`),
    decide: (userId: string, decision: "approve" | "reject", note?: string) =>
      post<{ user: AdminUser }>(`/admin/verifications/${userId}/${decision}`, { note }),
    users: (q = "") => get<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(q)}`),
    ban: (id: string, reason: string) => post<{ user: AdminUser }>(`/admin/users/${id}/ban`, { reason }),
    unban: (id: string) => post<{ user: AdminUser }>(`/admin/users/${id}/unban`),
    strike: (id: string, reason: string) => post<{ user: AdminUser }>(`/admin/users/${id}/strike`, { reason }),
    setAdmin: (id: string, isAdmin: boolean) => post<{ user: AdminUser }>(`/admin/users/${id}/admin`, { isAdmin }),
    reports: () => get<{ reports: Report[] }>("/admin/reports"),
    resolveReport: (id: string, action: "strike" | "dismiss", note?: string) =>
      post<{ report: Report }>(`/admin/reports/${id}/resolve`, { action, note }),
    otpLog: () => get<{ codes: OtpLogEntry[] }>("/admin/otp-log"),
    tasks: () => get<{ tasks: AdminTask[] }>("/admin/tasks"),
  },
};

/* ------------------------------------------------------------------ */
/* Admin-only shapes                                                   */
/* ------------------------------------------------------------------ */

export interface AdminUser {
  id: string;
  username: string;
  name: string;
  email: string;
  phone: string;
  role: string | null;
  avatarUrl: string | null;
  skills: string[];
  interests: string[];
  links: Record<string, string | null>;
  headline: string | null;
  bio: string | null;
  hourlyRate: number | null;
  rating: number;
  strikes: number;
  banned: boolean;
  isAdmin?: boolean;
  createdAt: string;
  verification: {
    status: string;
    fullName?: string;
    qualification?: string;
    /** Full value — the admin is the only one who sees it, to verify it. */
    aadhaar?: string;
    aadhaarMasked?: string;
    experience?: string;
    licences: { id: string; title: string; fileUrl: string; verified: boolean }[];
    submittedAt?: string | null;
    reviewedAt?: string | null;
    reviewedBy?: string | null;
    adminNote?: string | null;
  };
}

export interface OtpLogEntry {
  id: string;
  phone: string;
  code: string;
  purpose: string;
  consumed: boolean;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
}

export interface AdminTask {
  id: string;
  title: string;
  tag: string;
  status: string;
  budget: number;
  poster: string;
  acceptor: string | null;
  milestones: number;
  approved: number;
  lateEvents: number;
  escrow: { funded: boolean; amount: number; releasedAt: string | null };
  createdAt: string;
}
