/**
 * Talking to the SKILL LINK server from the phone.
 *
 * A phone has no idea what the laptop's IP is, so the address is asked for once
 * on first launch, checked against /api/health, and then remembered. Everything
 * afterwards is the same API the web app uses.
 */
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";

const TOKEN_KEY = "skilllink.token";
const HOST_KEY = "skilllink.host";

let origin = null;
let token = null;

/* ------------------------------------------------------------------ */
/* Server address                                                      */
/* ------------------------------------------------------------------ */

/**
 * A sensible first guess: Expo tells the app which machine served the bundle,
 * and that is nearly always the same laptop the server runs on.
 */
export function guessHost() {
  const configured = Constants.expoConfig?.extra?.apiUrl;
  if (configured) return configured;

  const hostUri =
    Constants.expoConfig?.hostUri ??
    Constants.expoGoConfig?.debuggerHost ??
    Constants.manifest2?.extra?.expoGo?.debuggerHost ??
    "";
  const host = String(hostUri).split(":")[0];
  return host ? `http://${host}:4500` : "";
}

export const getOrigin = () => origin;
export const apiUrl = () => `${origin}/api`;

/** Resolves an "/uploads/…" path into something <Image> can load. */
export const assetUrl = (path) =>
  !path ? undefined : path.startsWith("http") ? path : `${origin}${path}`;

export async function loadSession() {
  origin = (await SecureStore.getItemAsync(HOST_KEY)) || null;
  token = (await SecureStore.getItemAsync(TOKEN_KEY)) || null;
  return { origin, token };
}

export async function setHost(value) {
  origin = value.replace(/\/$/, "");
  await SecureStore.setItemAsync(HOST_KEY, origin);
}

export async function setToken(value) {
  token = value;
  if (value) await SecureStore.setItemAsync(TOKEN_KEY, value);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export const getToken = () => token;

/** Confirms a candidate address really is a SKILL LINK server. */
export async function probe(candidate) {
  const base = candidate.replace(/\/$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(`${base}/api/health`, { signal: controller.signal });
    const json = await response.json();
    return json?.service === "skill-link" ? { ok: true, info: json } : { ok: false };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Requests                                                            */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  constructor(message, status, payload = {}) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function request(method, path, body) {
  if (!origin) throw new ApiError("No server address set.", 0);
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;

  let response;
  try {
    response = await fetch(apiUrl() + path, {
      method,
      headers: {
        ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      "Can't reach the server. Check you're on the same Wi-Fi as the laptop.",
      0,
    );
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) await setToken(null);
    throw new ApiError(payload.error || `Request failed (${response.status})`, response.status, payload);
  }
  return payload;
}

const get = (path) => request("GET", path);
const post = (path, body) => request("POST", path, body);
const put = (path, body) => request("PUT", path, body);
const patch = (path, body) => request("PATCH", path, body);

/** Turns a picked image/video into the multipart shape RN's fetch expects. */
export function asUpload(asset, field = "proof") {
  const uri = asset.uri;
  const name = asset.fileName || uri.split("/").pop() || `${field}.jpg`;
  const extension = (name.split(".").pop() || "jpg").toLowerCase();
  const type =
    asset.type === "video" || ["mp4", "mov", "m4v"].includes(extension)
      ? `video/${extension === "mov" ? "quicktime" : extension}`
      : `image/${extension === "jpg" ? "jpeg" : extension}`;
  return { uri, name, type };
}

export const api = {
  health: () => get("/health"),

  auth: {
    requestOtp: (phone) => post("/auth/request-otp", { phone }),
    verifyOtp: (phone, code) => post("/auth/verify-otp", { phone, code, device: "Expo app" }),
    register: (input) => post("/auth/register", input),
    loginWithPassword: (identifier, password) => post("/auth/login", { identifier, password }),
    me: () => get("/auth/me"),
    logout: () => post("/auth/logout"),
    setRole: (role) => post("/auth/role", { role }),
    submitVerification: (form) => post("/auth/verification", form),
    setLocation: (input) => post("/auth/location", input),
  },

  tasks: {
    feed: () => get("/tasks/feed"),
    mine: () => get("/tasks/mine"),
    assigned: () => get("/tasks/assigned"),
    one: (id) => get(`/tasks/${id}`),
    create: (input) => post("/tasks", input),
    apply: (id, input) => post(`/tasks/${id}/apply`, input),
    decide: (taskId, appId, decision) => post(`/tasks/${taskId}/applications/${appId}/${decision}`),
    setMilestones: (id, milestones) => put(`/tasks/${id}/milestones`, { milestones }),
    agreeMilestones: (id) => post(`/tasks/${id}/milestones/agree`),
    requestAmend: (id, milestoneId, input) => post(`/tasks/${id}/milestones/${milestoneId}/amend`, input),
    submitProof: (id, milestoneId, form) => post(`/tasks/${id}/milestones/${milestoneId}/submit`, form),
    approveMilestone: (id, milestoneId) => post(`/tasks/${id}/milestones/${milestoneId}/approve`),
    rejectMilestone: (id, milestoneId, note) => post(`/tasks/${id}/milestones/${milestoneId}/reject`, { note }),
    report: (id, kind, reason) => post(`/tasks/${id}/report`, { kind, reason }),
    fundEscrow: (id) => post(`/tasks/${id}/escrow/fund`, {}),
    releaseEscrow: (id) => post(`/tasks/${id}/escrow/release`),
    review: (id, stars, comment) => post(`/tasks/${id}/review`, { stars, comment }),
  },

  chat: {
    conversations: () => get("/chat/conversations"),
    thread: (id) => get(`/chat/conversations/${id}`),
    send: (id, body) => post(`/chat/conversations/${id}/messages`, typeof body === "string" ? { body } : body),
    start: (userId, taskId) => post("/chat/conversations", { userId, taskId }),
  },

  users: {
    nearby: () => get("/users/nearby"),
    profile: (id) => get(`/users/${id}`),
    updateMe: (input) => patch("/users/me", input),
    uploadAvatar: (form) => post("/users/me/avatar", form),
    wallet: () => get("/users/me/wallet"),
    topUp: (amount) => post("/users/me/wallet/topup", { amount }),
    payFine: () => post("/users/me/wallet/pay-fine"),
    notifications: () => get("/users/me/notifications"),
    markNotificationsRead: () => post("/users/me/notifications/read"),
    teams: () => get("/users/teams/all"),
    createTeam: (form) => post("/users/teams", form),
    hireTeam: (id) => post(`/users/teams/${id}/hire`),
  },

  admin: {
    verifications: (status) => get(`/admin/verifications?status=${status}`),
    decide: (userId, decision, note) => post(`/admin/verifications/${userId}/${decision}`, { note }),
    overview: () => get("/admin/overview"),
  },
};
