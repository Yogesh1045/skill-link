/**
 * Where the app finds the server.
 *
 * The same build has to work when you open it on this laptop (localhost) and
 * when a phone or another machine opens it over Wi-Fi (192.168.x.x), so the
 * address is derived from whatever host the page was loaded from rather than
 * hard-coded. Nothing needs reconfiguring when your router hands out a new IP.
 */

/** Must match SKILLLINK_PORT's default in server/src/index.js. */
const DEFAULT_SERVER_PORT = "4500";

function resolveApiOrigin(): string {
  // An explicit override always wins — useful if you run the server elsewhere.
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured) return configured.replace(/\/$/, "");

  if (typeof window === "undefined") return `http://localhost:${DEFAULT_SERVER_PORT}`;

  const { protocol, hostname, port } = window.location;

  // Served by the Node server itself (production build) — same origin.
  if (port === DEFAULT_SERVER_PORT) return `${protocol}//${hostname}:${port}`;

  /**
   * Vite dev server: it proxies /api, /uploads and /socket.io to the backend
   * (web-frontend/vite.config.ts), so stay on the page's own address. A phone
   * (Expo Go) then only needs one port reachable, and there is no CORS.
   */
  if (import.meta.env.DEV) return `${protocol}//${window.location.host}`;

  // Vite dev server on 5173, or any other host: the API sits on 4000 of the
  // same machine you loaded the page from.
  return `${protocol}//${hostname}:${DEFAULT_SERVER_PORT}`;
}

export const API_ORIGIN = resolveApiOrigin();
export const API_URL = `${API_ORIGIN}/api`;

/** Turns a stored "/uploads/x.jpg" into something an <img> can actually load. */
export const assetUrl = (path?: string | null): string | undefined =>
  !path ? undefined : path.startsWith("http") ? path : `${API_ORIGIN}${path}`;

/** The blueprint's rule: you only see work happening around you. */
export const RADIUS_KM = 3;

export const STORAGE_KEY = "skilllink.token";
