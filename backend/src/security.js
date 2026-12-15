/**
 * SKILL LINK — baseline hardening.
 *
 * None of this is exotic. It is the handful of headers and limits that every
 * HTTP service should have had on day one, kept in one file so what the server
 * promises about itself is readable in one sitting.
 *
 * What this deliberately does NOT do is lock CORS down to an allowlist. The
 * allowed origins here are "whatever device on your Wi-Fi you opened this on",
 * which cannot be enumerated ahead of time — a phone gets a new DHCP lease and
 * the allowlist is wrong. That trade is the LAN design of the product, and it
 * is recorded as an accepted risk in the security report rather than papered
 * over here.
 */

import crypto from "node:crypto";
import fs from "node:fs";

/* ------------------------------------------------------------------ */
/* Response headers                                                    */
/* ------------------------------------------------------------------ */

/**
 * The headers a browser needs to stop treating our responses as something they
 * are not. Each one closes a specific hole:
 *
 *   X-Content-Type-Options  stops a browser sniffing a JSON body as HTML and
 *                           running script it finds inside
 *   X-Frame-Options         stops the admin console being framed by a page
 *                           that then clicks its buttons for the user
 *   Referrer-Policy         stops a task id or a session-bearing URL leaking
 *                           to a third party in the Referer header
 *   Content-Security-Policy a last line under XSS: even if markup gets in,
 *                           it cannot pull script from somewhere else
 *   Permissions-Policy      the app asks for location itself; nothing embedded
 *                           in it ever should
 */
export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(self), camera=(self), microphone=()");

  /**
   * 'unsafe-inline' for styles is the price of the inline style attributes the
   * UI uses for theming; scripts get no such exemption. `connect-src *` is the
   * LAN rule again — the web app talks to whatever address served it.
   */
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "connect-src *",
      "frame-src https://accounts.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join("; "),
  );

  next();
}

/* ------------------------------------------------------------------ */
/* The admin console's own policy                                      */
/* ------------------------------------------------------------------ */

/**
 * The admin console is a single HTML file with its JavaScript inline, which
 * the app-wide policy above forbids. Allowing 'unsafe-inline' everywhere to
 * accommodate one page would throw away the protection for every other page,
 * so instead the page's own script blocks are hashed and only those hashes are
 * permitted. Anything injected into the page later has a different hash and is
 * still refused.
 *
 * Hashes are computed from the file and cached against its mtime, so editing
 * the console during development cannot leave a stale policy behind.
 */
let adminCspCache = { mtimeMs: 0, value: null };

export function adminCspFor(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    // The file is missing; the route will 404 anyway, so any policy will do.
    return "default-src 'self'";
  }

  if (adminCspCache.value && adminCspCache.mtimeMs === stat.mtimeMs) return adminCspCache.value;

  const html = fs.readFileSync(filePath, "utf8");
  const hashes = [];
  for (const [, body] of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    /**
     * Normalised to LF first. The file on disk may have CRLF line endings —
     * git converts them on Windows checkouts — but a browser hashes the script
     * text after parsing, which uses LF. Hashing the raw bytes produces a
     * digest that is correct about the file and useless to the browser.
     */
    const text = body.replace(/\r\n/g, "\n");
    hashes.push(`'sha256-${crypto.createHash("sha256").update(text, "utf8").digest("base64")}'`);
  }

  const value = [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src *",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");

  adminCspCache = { mtimeMs: stat.mtimeMs, value };
  return value;
}

/* ------------------------------------------------------------------ */
/* Rate limiting                                                       */
/* ------------------------------------------------------------------ */

/**
 * A small fixed-window limiter, in memory.
 *
 * In memory is the honest choice for a single-process server that stores its
 * whole database in one JSON file: a Redis-backed limiter would be the only
 * distributed thing in the building. If this ever runs behind more than one
 * process, this needs to move with it.
 */
const buckets = new Map();

/** Keeps the map from growing without bound on a long-running server. */
function sweep(now) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

let lastSweep = 0;

/**
 * Builds a limiter middleware.
 *
 * @param {object}   options
 * @param {number}   options.max        requests allowed inside the window
 * @param {number}   options.windowMs   how long the window lasts
 * @param {string}   options.name       what to call it in the error message
 * @param {Function} [options.keyOf]    how to bucket a request; defaults to IP
 */
export function rateLimit({ max, windowMs, name, keyOf }) {
  return function limiter(req, res, next) {
    const now = Date.now();

    // Opportunistic cleanup — cheaper than a timer, and good enough.
    if (now - lastSweep > windowMs) {
      sweep(now);
      lastSweep = now;
    }

    const key = `${name}:${keyOf ? keyOf(req) : req.ip}`;
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", String(max - 1));
      return next();
    }

    bucket.count += 1;

    if (bucket.count > max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfter));
      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", "0");
      return res.status(429).json({
        error: `Too many attempts. Try again in ${retryAfter}s.`,
        retryAfter,
      });
    }

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    next();
  };
}

/**
 * The sign-in door.
 *
 * Generous enough that a person fat-fingering their password four times in a
 * row never sees it, tight enough that guessing a password over the wire stops
 * being worth anyone's afternoon.
 */
export const signInLimiter = rateLimit({
  name: "signin",
  max: 20,
  windowMs: 5 * 60 * 1000,
  // Bucketed per address AND per account, so one person hammering their own
  // login cannot lock out everybody else behind the same NAT.
  keyOf: (req) => `${req.ip}|${String(req.body?.identifier ?? req.body?.phone ?? "").toLowerCase()}`,
});

/**
 * Creating accounts.
 *
 * Bucketed by address alone, because a signup carries no identifier to bucket
 * on yet. The ceiling is deliberately generous: on a shared Wi-Fi a whole
 * classroom can sign up inside one window, and the thing actually being
 * stopped here is a script minting hundreds of accounts, not a crowd.
 */
export const signUpLimiter = rateLimit({
  name: "signup",
  max: 60,
  windowMs: 5 * 60 * 1000,
});

/** Issuing one-time codes costs real money once an SMS provider is wired up. */
export const otpLimiter = rateLimit({
  name: "otp",
  max: 10,
  windowMs: 10 * 60 * 1000,
  keyOf: (req) => `${req.ip}|${String(req.body?.phone ?? req.body?.email ?? "").toLowerCase()}`,
});

/** Only used by the tests, so one run cannot poison the next. */
export function resetRateLimits() {
  buckets.clear();
}
