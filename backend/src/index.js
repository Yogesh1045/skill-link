/**
 * SKILL LINK — the server that runs on this laptop.
 *
 * It is the single source of truth for every client on the Wi-Fi: the browser
 * on this machine, a browser on any other machine, and the Expo app on a phone
 * all talk to this process and all receive the same live events. Nothing is
 * stored anywhere but this laptop's disk.
 */
import "./env.js"; // must come first — later modules read process.env

import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";

import { db, UPLOAD_DIR, saveNow } from "./store.js";
import { securityHeaders, adminCspFor } from "./security.js";
import { attachUser } from "./auth.js";
import { attachRealtime, onlineCount } from "./realtime.js";
import { lanAddresses, RADIUS_KM } from "./util.js";
import { smsEnabled, providerName } from "./sms.js";
import { emailEnabled, emailProviderName } from "./email.js";

import authRoutes from "./routes/auth.js";
import taskRoutes from "./routes/tasks.js";
import chatRoutes from "./routes/chat.js";
import userRoutes from "./routes/users.js";
import adminRoutes from "./routes/admin.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = path.join(HERE, "..", "..", "dist");
const ADMIN_PAGE = path.join(HERE, "..", "public", "admin.html");
// Deliberately not `PORT`: that name is set by all sorts of tooling, and when
// the web dev server and this one are launched together they would both claim
// it. SKILLLINK_PORT belongs to this process alone. 4500 is the default because
// 3000/4000/8000 are the ports something else on a dev machine already has.
const PORT = Number(process.env.SKILLLINK_PORT ?? 4500);

const app = express();

/**
 * Nothing needs to know what this is built with, and "Express" is a free hint
 * about which CVEs to try.
 */
app.disable("x-powered-by");

app.use(securityHeaders);

// Wide-open CORS is the right call here: the allowed origins are "whatever
// device on your Wi-Fi you open this on", which we cannot enumerate ahead of
// time. The server is not reachable from outside the LAN.
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(attachUser);

// Uploaded proof photos, videos and licences.
app.use(
  "/uploads",
  express.static(UPLOAD_DIR, {
    maxAge: "1h",
    setHeaders: (res) => res.set("Cross-Origin-Resource-Policy", "cross-origin"),
  }),
);

/** Lets a phone confirm it can see the server before anyone tries to sign in. */
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "skill-link",
    time: new Date().toISOString(),
    radiusKm: RADIUS_KM,
    online: onlineCount(),
    users: db.users.length,
    tasks: db.tasks.filter((t) => !t.deletedAt).length,
  });
});

/**
 * The admin console is a page of its own, served straight from this server
 * rather than bundled into the marketplace app. It has its own sign-in, and
 * everything it can do goes through /api/admin, which rejects anyone whose
 * account isn't flagged as an admin.
 */
app.get(["/admin", "/admin.html"], (_req, res) => {
  /**
   * The console is one self-contained file with its script inline, and the
   * app-wide policy allows no inline script — so without this the page is
   * served, silently blocked, and sits on "Loading…" forever.
   *
   * Rather than punching 'unsafe-inline' into the policy for the whole app,
   * this one route gets its own, built from the SHA-256 of the page's own
   * script blocks. The browser then runs exactly the code we shipped and
   * nothing else, so an injected <script> is still refused. The hashes are
   * read from the file on the way out, so editing the page cannot leave them
   * stale.
   */
  res.setHeader("Content-Security-Policy", adminCspFor(ADMIN_PAGE));
  res.sendFile(ADMIN_PAGE);
});

app.use("/api/auth", authRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/users", userRoutes);
app.use("/api/admin", adminRoutes);

// If the web app has been built, this same server hosts it — so one address and
// one port covers the site and the API for every device on the network.
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  // Everything that isn't the API, an upload or the admin page belongs to the
  // marketplace app's client-side router.
  app.get(/^(?!\/api|\/uploads|\/admin).*/, (_req, res) =>
    res.sendFile(path.join(WEB_DIST, "index.html")),
  );
}

app.use((_req, res) => res.status(404).json({ error: "Not found." }));

// Multer and validation errors should read like sentences, not stack traces.
app.use((err, _req, res, _next) => {
  const status = err.status ?? (err.code === "LIMIT_FILE_SIZE" ? 413 : 400);
  console.error("[api]", err.message);
  res.status(status).json({ error: err.message ?? "Something went wrong." });
});

const server = http.createServer(app);
attachRealtime(server);

server.listen(PORT, "0.0.0.0", () => {
  const addresses = lanAddresses();
  const primary = addresses[0]?.address ?? "localhost";
  const line = "─".repeat(58);

  // Both ports serve the app and the admin page: this one directly (when the
  // web app has been built), and 8080 through the dev server's proxy. Rather
  // than guess which one is live, say both — 8080 is the one to share while
  // `npm run dev` is running, 4500 after `npm run serve`.
  const bundled = fs.existsSync(WEB_DIST);

  console.log(`\n┌${line}┐`);
  console.log(`│  SKILL LINK server is running`.padEnd(59) + "│");
  console.log(`├${line}┤`);
  console.log(`│  ON THIS LAPTOP`.padEnd(59) + "│");
  console.log(`│    App        : http://localhost:8080`.padEnd(59) + "│");
  console.log(`│    Admin page : http://localhost:8080/admin`.padEnd(59) + "│");

  if (addresses.length) {
    console.log(`├${line}┤`);
    console.log(`│  SHARE THESE — same Wi-Fi / same network`.padEnd(59) + "│");
    for (const { name, address } of addresses) {
      console.log(`│    App        : http://${address}:8080`.padEnd(59) + `│  (${name})`);
      console.log(`│    Admin page : http://${address}:8080/admin`.padEnd(59) + "│");
    }
    console.log(`│    Phone      : Expo asks for http://${primary}:${PORT}`.padEnd(59) + "│");
    if (bundled) {
      console.log(`│`.padEnd(59) + "│");
      console.log(`│    After 'npm run serve', use :${PORT} instead of :8080`.padEnd(59) + "│");
    }
  } else {
    console.log(`├${line}┤`);
    console.log(`│  Not on a network — only this laptop can reach it.`.padEnd(59) + "│");
  }

  console.log(`├${line}┤`);
  console.log(`│  Data lives in  : server/data/db.json`.padEnd(59) + "│");
  console.log(`│  Uploads in     : server/data/uploads/`.padEnd(59) + "│");
  console.log(`│  Task radius    : ${RADIUS_KM} km`.padEnd(59) + "│");
  console.log(`├${line}┤`);
  if (!db.users.length) {
    console.log(`│  First account created becomes the ADMIN.`.padEnd(59) + "│");
  } else {
    const admins = db.users.filter((u) => u.isAdmin).map((u) => u.username);
    console.log(`│  Admin: ${admins.join(", ") || "none"}`.padEnd(59) + "│");
    console.log(`│  ${db.users.length} user(s) registered`.padEnd(59) + "│");
  }
  if (smsEnabled()) console.log(`│  OTP by SMS   via ${providerName()}`.padEnd(59) + "│");
  if (emailEnabled()) console.log(`│  OTP by email via ${emailProviderName()}`.padEnd(59) + "│");
  if (!smsEnabled() && !emailEnabled())
    console.log(`│  OTP codes are printed here — no provider set.`.padEnd(59) + "│");
  console.log(`└${line}┘\n`);
});

// A port clash is the one failure that happens often enough to deserve a
// sentence instead of a stack trace.
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\n[!] Port ${PORT} is already in use by another program.\n` +
        `    Start SKILL LINK on a different port, e.g.\n` +
        `      SKILLLINK_PORT=4600 npm run server\n` +
        `    and set VITE_API_URL=http://localhost:4600 for the web app.\n`,
    );
    process.exit(1);
  }
  throw err;
});

process.on("uncaughtException", (err) => {
  console.error("[fatal]", err);
  saveNow();
});
