import crypto from "node:crypto";
import os from "node:os";

/* ------------------------------------------------------------------ */
/* Ids & codes                                                         */
/* ------------------------------------------------------------------ */

export const id = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString("hex")}`;

export const token = () => crypto.randomBytes(32).toString("hex");

/** A real six-digit OTP, drawn from a CSPRNG rather than Math.random. */
export const otpCode = () => String(crypto.randomInt(100000, 1000000));

export const now = () => new Date().toISOString();

/* ------------------------------------------------------------------ */
/* Geo — the 3 km rule                                                 */
/* ------------------------------------------------------------------ */

/** Everything in the feed is scoped to this radius, per the blueprint. */
export const RADIUS_KM = 3;

const R_EARTH_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return Infinity;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.sqrt(h));
}

export const withinRadius = (a, b, km = RADIUS_KM) => distanceKm(a, b) <= km;

/**
 * "The location shouldn't have to be exact" — so exact coordinates never leave
 * the server. We snap to a ~250 m grid and add a deterministic offset derived
 * from the owner's id, which keeps the blur stable (it doesn't jitter around on
 * every refresh, which would let someone average it back to the true point).
 */
const GRID = 0.0025; // ≈ 250 m of latitude

export function fuzzLocation(location, seed = "") {
  if (!location || location.lat == null) return null;
  const hash = crypto.createHash("sha256").update(seed).digest();
  const offLat = ((hash[0] / 255) - 0.5) * GRID;
  const offLng = ((hash[1] / 255) - 0.5) * GRID;
  return {
    lat: Math.round((location.lat + offLat) / GRID) * GRID,
    lng: Math.round((location.lng + offLng) / GRID) * GRID,
    label: location.label ?? null,
    approximate: true,
    accuracyM: 250,
  };
}

/** Human-friendly distance for the UI: "600 m away", "1.8 km away". */
export function describeDistance(km) {
  if (!Number.isFinite(km)) return null;
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m away`;
  return `${km.toFixed(1)} km away`;
}

/* ------------------------------------------------------------------ */
/* Networking                                                          */
/* ------------------------------------------------------------------ */

/**
 * Every IPv4 address this laptop answers on, best candidate first. Phones on
 * the same Wi-Fi need one of these, so we print the whole list at boot rather
 * than guessing which adapter is the real one.
 */
export function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      // 169.254.x.x means the adapter never got a DHCP lease — printing it
      // would just send someone chasing an address nothing can reach.
      if (a.address.startsWith("169.254.")) continue;
      out.push({ name, address: a.address });
    }
  }
  // Ordinary home Wi-Fi/LAN ranges beat virtual adapters (WSL, Docker, VMs).
  const homely = (ip) =>
    ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : 2;
  return out.sort((x, y) => homely(x.address) - homely(y.address));
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Aadhaar is only ever shown in full to the admin who has to verify it. */
export const maskAadhaar = (value) =>
  value ? `XXXX XXXX ${String(value).replace(/\s/g, "").slice(-4)}` : null;

/**
 * Enough of an address to recognise your own, not enough to learn someone
 * else's. Shown on the OTP screen so you can tell which inbox to open.
 */
export const maskEmail = (value) => {
  const [name, domain] = String(value ?? "").split("@");
  if (!name || !domain) return null;
  const head = name.slice(0, name.length > 3 ? 2 : 1);
  return `${head}${"•".repeat(Math.max(3, name.length - head.length))}@${domain}`;
};

/** Same idea for a number the caller hasn't proved they already know. */
export const maskPhone = (value) => {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length === 10 ? `${digits.slice(0, 2)}•••••${digits.slice(-3)}` : null;
};

export function initialsOf(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "??";
  return (parts[0][0] + (parts[1]?.[0] ?? parts[0][1] ?? "")).toUpperCase();
}
