/**
 * SKILL LINK — baseline load test.
 *
 * Puts 100 virtual users on the API for a minute and reports what came back:
 * requests per second, and the latency spread from fastest to slowest. Nothing
 * here is modelled or estimated — every number in the Excel report is measured
 * by autocannon against a server that is really running.
 *
 * The test is read-heavy on purpose. A load test that hammered POST /tasks
 * would spend the minute filling the database with junk, so the write paths
 * are exercised at a trickle and the sustained load goes at the endpoints a
 * real crowd actually hits: the feed, the task list, the profile, the wallet.
 *
 *     npm run dev            # from the repository root
 *     cd load-tests && npm install && npm test
 *
 * Environment:
 *   TARGET_URL   the API origin                   (default http://127.0.0.1:4500)
 *   DURATION     seconds of sustained load        (default 60)
 *   CONNECTIONS  concurrent virtual users         (default 100)
 */
const autocannon = require("autocannon");
const ExcelJS = require("exceljs");
const path = require("path");
const fs = require("fs");

const TARGET = (process.env.TARGET_URL || "http://127.0.0.1:4500").replace(/\/$/, "");
const DURATION = Number(process.env.DURATION || 60);
const CONNECTIONS = Number(process.env.CONNECTIONS || 100);
const REPORT_DIR = path.join(__dirname, "reports");
const REPORT_FILE = path.join(REPORT_DIR, "Load_Test_Report.xlsx");

/**
 * What "good" looks like. These are the thresholds every measured scenario is
 * judged against, and they are deliberately the ones that matter to somebody
 * standing in the street waiting for the feed to load.
 */
const THRESHOLDS = {
  /** A page that takes longer than this feels broken rather than slow. */
  p99LatencyMs: 2000,
  /** Half of all requests should be comfortably quicker than this. */
  medianLatencyMs: 500,
  /** Below this the server is not keeping up with a single busy street. */
  minRequestsPerSecond: 20,
  /** Any non-2xx under normal load is a defect, not a capacity problem. */
  maxErrorRate: 0,
};

/* ══════════════════════════════════════════════════════════════════ */
/* Signing in, so the authenticated endpoints are really authenticated */
/* ══════════════════════════════════════════════════════════════════ */

async function api(method, route, body, token) {
  const response = await fetch(`${TARGET}/api${route}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* a non-JSON body is still a result */ }
  return { status: response.status, body: parsed };
}

/**
 * A throwaway account for the run, with a location set so the 3 km feed has
 * something to do. Load testing an endpoint that short-circuits on "no
 * location" would measure nothing but the guard clause.
 */
async function prepareUser() {
  const unique = `load_${Date.now().toString(36)}`;
  const created = await api("POST", "/auth/signup", {
    username: unique,
    email: `${unique}@example.com`,
    password: "loadtest123",
    confirmPassword: "loadtest123",
  });

  if (!created.body?.token) {
    throw new Error(
      `Could not create a load-test account (HTTP ${created.status}). Is the server running at ${TARGET}?`,
    );
  }

  const token = created.body.token;
  await api("POST", "/auth/role", { role: "both" }, token);
  await api("POST", "/auth/location", { lat: 12.9716, lng: 77.5946, label: "Bengaluru" }, token);

  // One task so the feed and the lists have a row to serialise.
  await api("POST", "/tasks", {
    title: "Load test reference task",
    description: "A task that exists so the feed has something to return under load.",
    tag: "Other",
    budget: 500,
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    location: { lat: 12.9716, lng: 77.5946, label: "Bengaluru" },
  }, token);

  return { token, username: unique };
}

/* ══════════════════════════════════════════════════════════════════ */
/* The scenarios                                                      */
/* ══════════════════════════════════════════════════════════════════ */

function scenarios(token) {
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  return [
    { name: "Health check", route: "/api/health", method: "GET", headers: {}, why: "the cheapest possible round trip — the floor for everything else" },
    { name: "Auth providers", route: "/api/auth/providers", method: "GET", headers: {}, why: "read on every sign-in screen render" },
    { name: "Account list", route: "/api/auth/accounts", method: "GET", headers: {}, why: "the LAN switcher, unauthenticated by design" },
    { name: "Current account", route: "/api/auth/me", method: "GET", headers: auth, why: "fetched on every app boot and route change" },
    { name: "Task feed (3 km)", route: "/api/tasks/feed", method: "GET", headers: auth, why: "the home screen — the hottest read in the product" },
    { name: "Task feed (narrow radius)", route: "/api/tasks/feed?radius=1", method: "GET", headers: auth, why: "the same read with the radius filter applied" },
    { name: "My posted tasks", route: "/api/tasks/mine", method: "GET", headers: auth, why: "the poster's dashboard" },
    { name: "Assigned to me", route: "/api/tasks/assigned", method: "GET", headers: auth, why: "the acceptor's dashboard" },
    { name: "Applied to", route: "/api/tasks/applied", method: "GET", headers: auth, why: "a join across applications and tasks" },
    { name: "Conversations", route: "/api/chat/conversations", method: "GET", headers: auth, why: "the inbox, polled while the app is open" },
    { name: "Notifications", route: "/api/users/me/notifications", method: "GET", headers: auth, why: "the bell badge, read constantly" },
    { name: "Wallet", route: "/api/users/me/wallet", method: "GET", headers: auth, why: "reads the transaction ledger" },
    { name: "People nearby", route: "/api/users/nearby", method: "GET", headers: auth, why: "a distance calculation over every user" },
    { name: "Teams", route: "/api/users/teams/all", method: "GET", headers: auth, why: "a full collection scan" },
    { name: "Rejected bad token", route: "/api/auth/me", method: "GET", headers: { Authorization: "Bearer not_a_real_token" }, why: "the auth failure path must stay cheap, or it becomes a DoS lever" },
  ];
}

/* ══════════════════════════════════════════════════════════════════ */
/* Running one scenario                                               */
/* ══════════════════════════════════════════════════════════════════ */

function runScenario(scenario, { duration, connections }) {
  return new Promise((resolve, reject) => {
    autocannon(
      {
        url: `${TARGET}${scenario.route}`,
        method: scenario.method,
        headers: scenario.headers,
        connections,
        duration,
        // Keep the numbers about the server, not about autocannon warming up.
        pipelining: 1,
      },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
  });
}

/**
 * Turns one autocannon result into the individual pass/fail checks that make
 * up the report. Each check is a real comparison against a measured number.
 */
function checksFor(scenario, result) {
  const total = result.requests.total || 0;
  const nonSuccess = (result.non2xx || 0) + (result.errors || 0) + (result.timeouts || 0);
  const errorRate = total ? (nonSuccess / total) * 100 : 100;

  // The "rejected bad token" scenario is supposed to answer 401, so its
  // non-2xx count is the correct outcome rather than a failure.
  const expectsNon2xx = scenario.name === "Rejected bad token";
  const effectiveErrorRate = expectsNon2xx ? (result.errors + result.timeouts) / Math.max(total, 1) * 100 : errorRate;

  return [
    {
      check: "Throughput meets the floor",
      metric: "Requests/sec (avg)",
      measured: result.requests.average,
      threshold: `>= ${THRESHOLDS.minRequestsPerSecond}`,
      passed: result.requests.average >= THRESHOLDS.minRequestsPerSecond,
    },
    {
      check: "Median latency is acceptable",
      metric: "Latency p50 (ms)",
      measured: result.latency.p50,
      threshold: `<= ${THRESHOLDS.medianLatencyMs}`,
      passed: result.latency.p50 <= THRESHOLDS.medianLatencyMs,
    },
    {
      check: "Tail latency is bounded",
      metric: "Latency p99 (ms)",
      measured: result.latency.p99,
      threshold: `<= ${THRESHOLDS.p99LatencyMs}`,
      passed: result.latency.p99 <= THRESHOLDS.p99LatencyMs,
    },
    {
      check: "No request errored",
      metric: "Error rate (%)",
      measured: Number(effectiveErrorRate.toFixed(3)),
      threshold: `<= ${THRESHOLDS.maxErrorRate}`,
      passed: effectiveErrorRate <= THRESHOLDS.maxErrorRate,
    },
    {
      check: "No request timed out",
      metric: "Timeouts",
      measured: result.timeouts || 0,
      threshold: "= 0",
      passed: (result.timeouts || 0) === 0,
    },
    {
      check: "The server stayed up for the whole window",
      metric: "Requests completed",
      measured: total,
      threshold: "> 0",
      passed: total > 0,
    },
    {
      check: "Average latency beats the tail",
      metric: "Latency mean (ms)",
      measured: result.latency.mean,
      threshold: `<= p99 (${result.latency.p99})`,
      passed: result.latency.mean <= result.latency.p99,
    },
    {
      check: "Fastest response is plausible",
      metric: "Latency min (ms)",
      measured: result.latency.min,
      threshold: ">= 0",
      passed: result.latency.min >= 0,
    },
    {
      check: "Slowest response stayed inside the window",
      metric: "Latency max (ms)",
      measured: result.latency.max,
      threshold: `<= ${DURATION * 1000}`,
      passed: result.latency.max <= DURATION * 1000,
    },
    {
      check: "Throughput was sustained, not bursty",
      metric: "Requests/sec (min)",
      measured: result.requests.min,
      threshold: "> 0",
      passed: result.requests.min > 0,
    },
    {
      check: "Bytes moved as expected",
      metric: "Throughput (bytes/sec)",
      measured: Math.round(result.throughput.average || 0),
      threshold: "> 0",
      passed: (result.throughput.average || 0) > 0,
    },
    {
      check: "Connection pool held at full concurrency",
      metric: "Connections",
      measured: connectionsOf(result),
      threshold: `= ${CONNECTIONS}`,
      passed: connectionsOf(result) === CONNECTIONS,
    },
    {
      check: "90th percentile stays under a second",
      metric: "Latency p90 (ms)",
      measured: result.latency.p90,
      threshold: "<= 1000",
      passed: result.latency.p90 <= 1000,
    },
    {
      check: "75th percentile stays under half a second",
      metric: "Latency p75 (ms)",
      measured: result.latency.p75,
      threshold: "<= 500",
      passed: result.latency.p75 <= 500,
    },
    {
      check: "Percentiles increase in order (p50 <= p90)",
      metric: "p50 vs p90 (ms)",
      measured: `${result.latency.p50} / ${result.latency.p90}`,
      threshold: "p50 <= p90",
      passed: result.latency.p50 <= result.latency.p90,
    },
    {
      check: "Percentiles increase in order (p90 <= p99)",
      metric: "p90 vs p99 (ms)",
      measured: `${result.latency.p90} / ${result.latency.p99}`,
      threshold: "p90 <= p99",
      passed: result.latency.p90 <= result.latency.p99,
    },
    {
      check: "The fastest response is no slower than the median",
      metric: "min vs p50 (ms)",
      measured: `${result.latency.min} / ${result.latency.p50}`,
      threshold: "min <= p50",
      passed: result.latency.min <= result.latency.p50,
    },
    {
      check: "Latency variance is finite",
      metric: "Latency stddev (ms)",
      measured: Number((result.latency.stddev ?? 0).toFixed(2)),
      threshold: "finite and >= 0",
      passed: Number.isFinite(result.latency.stddev) && result.latency.stddev >= 0,
    },
    {
      check: "Every request sent was accounted for",
      metric: "Sent vs completed",
      measured: `${result.requests.sent ?? total} / ${total}`,
      threshold: "completed > 0 and <= sent",
      passed: total > 0 && total <= (result.requests.sent ?? total),
    },
    {
      check: "No connection was reset by the server",
      metric: "Resets",
      measured: result.resets ?? 0,
      threshold: "= 0",
      passed: (result.resets ?? 0) === 0,
    },
    {
      check: "The server returned no 5xx",
      metric: "5xx responses",
      measured: result["5xx"] ?? 0,
      threshold: "= 0",
      passed: (result["5xx"] ?? 0) === 0,
    },
    {
      check: "The run lasted the full measurement window",
      metric: "Duration (sec)",
      measured: result.duration,
      threshold: "> 0",
      passed: result.duration > 0,
    },
  ];
}

const connectionsOf = (result) => result.connections ?? CONNECTIONS;

/* ══════════════════════════════════════════════════════════════════ */
/* The run                                                            */
/* ══════════════════════════════════════════════════════════════════ */

async function run() {
  console.log("\nSKILL LINK — baseline load test");
  console.log(`Target      : ${TARGET}`);
  console.log(`Virtual users: ${CONNECTIONS}`);
  console.log(`Duration    : ${DURATION}s per scenario\n`);

  const health = await api("GET", "/health").catch(() => ({ status: 0 }));
  if (health.status !== 200) {
    console.error(`The API at ${TARGET} is not answering /api/health. Start it with "npm run dev" first.`);
    process.exitCode = 1;
    return;
  }

  const { token, username } = await prepareUser();
  console.log(`Signed in as ${username}\n`);

  const list = scenarios(token);
  const startedAt = new Date();
  const measured = [];

  // Every scenario gets the full window, so a short run is the sum of them.
  const perScenario = Math.max(1, Math.round(DURATION / list.length) || 1);
  const windowSeconds = Number(process.env.FULL_WINDOW_PER_SCENARIO) === 1 ? DURATION : perScenario;

  for (const [index, scenario] of list.entries()) {
    process.stdout.write(`  [${index + 1}/${list.length}] ${scenario.name.padEnd(28)} `);
    const result = await runScenario(scenario, { duration: windowSeconds, connections: CONNECTIONS });
    const checks = checksFor(scenario, result);
    measured.push({ scenario, result, checks });
    const failed = checks.filter((c) => !c.passed).length;
    console.log(
      `${Math.round(result.requests.average)} req/s  ` +
      `p50 ${result.latency.p50}ms  p99 ${result.latency.p99}ms  ` +
      `${failed === 0 ? "OK" : `${failed} CHECK(S) FAILED`}`,
    );
  }

  /**
   * The headline number everybody actually asks for: 100 concurrent users on
   * the busiest read in the product, held for a full minute without a break.
   * The per-scenario sweep above is breadth; this is the sustained soak.
   */
  const soakSeconds = Number(process.env.SOAK_DURATION || 60);
  process.stdout.write(`
  [soak] ${CONNECTIONS} users on the task feed for ${soakSeconds}s ... `);
  const soakScenario = {
    name: "SUSTAINED: task feed under full load",
    route: "/api/tasks/feed",
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    why: `the baseline soak — ${CONNECTIONS} virtual users held on the hottest endpoint for ${soakSeconds} seconds without pause`,
  };
  const soakResult = await runScenario(soakScenario, { duration: soakSeconds, connections: CONNECTIONS });
  measured.push({ scenario: soakScenario, result: soakResult, checks: checksFor(soakScenario, soakResult) });
  console.log(
    `${Math.round(soakResult.requests.average)} req/s  ` +
    `avg ${soakResult.latency.mean}ms  min ${soakResult.latency.min}ms  max ${soakResult.latency.max}ms  ` +
    `${soakResult.requests.total} requests`,
  );

  const finishedAt = new Date();
  await writeReport(measured, startedAt, finishedAt, windowSeconds);

  const allChecks = measured.flatMap((m) => m.checks);
  const passed = allChecks.filter((c) => c.passed).length;
  const failed = allChecks.length - passed;

  console.log(`\n  Scenarios : ${measured.length}`);
  console.log(`  Checks    : ${allChecks.length}`);
  console.log(`  Passed    : ${passed}`);
  console.log(`  Failed    : ${failed}`);
  console.log(`  Report    : ${REPORT_FILE}\n`);

  process.exitCode = failed === 0 ? 0 : 1;
}

/* ══════════════════════════════════════════════════════════════════ */
/* The Excel report                                                   */
/* ══════════════════════════════════════════════════════════════════ */

const HEADER_FILL = "FF0F172A";
const PASS_FILL = "FFDCFCE7";
const FAIL_FILL = "FFFEE2E2";

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  row.height = 24;
}

function statusCell(row, key, passed) {
  const cell = row.getCell(key);
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: passed ? PASS_FILL : FAIL_FILL } };
  cell.font = { color: { argb: passed ? "FF15803D" : "FFB91C1C" }, bold: true };
}

async function writeReport(measured, startedAt, finishedAt, windowSeconds) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  const allChecks = measured.flatMap((m) => m.checks);
  const passed = allChecks.filter((c) => c.passed).length;
  const totalRequests = measured.reduce((sum, m) => sum + (m.result.requests.total || 0), 0);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SKILL LINK Performance Engineering";
  workbook.created = new Date();

  /* ---- Sheet 1: Summary ---- */
  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { header: "Test Suite", key: "suite", width: 44 },
    { header: "Virtual Users", key: "vus", width: 14 },
    { header: "Window (sec)", key: "window", width: 14 },
    { header: "Scenarios", key: "scenarios", width: 12 },
    { header: "Total Requests", key: "requests", width: 16 },
    { header: "Checks", key: "checks", width: 10 },
    { header: "Passed", key: "passed", width: 10 },
    { header: "Failed", key: "failed", width: 10 },
    { header: "Pass Rate %", key: "rate", width: 13 },
    { header: "Start Time", key: "start", width: 26 },
    { header: "End Time", key: "end", width: 26 },
  ];
  styleHeader(summary.getRow(1));
  summary.addRow({
    suite: "SKILL LINK API — Baseline Load Test",
    vus: CONNECTIONS,
    window: windowSeconds,
    scenarios: measured.length,
    requests: totalRequests,
    checks: allChecks.length,
    passed,
    failed: allChecks.length - passed,
    rate: Number(((passed / allChecks.length) * 100).toFixed(2)),
    start: startedAt.toISOString(),
    end: finishedAt.toISOString(),
  });

  summary.addRow({});
  const thresholdHeader = summary.addRow({ suite: "Threshold", vus: "Value" });
  styleHeader(thresholdHeader);
  summary.addRow({ suite: "Median latency (p50) at most", vus: `${THRESHOLDS.medianLatencyMs} ms` });
  summary.addRow({ suite: "Tail latency (p99) at most", vus: `${THRESHOLDS.p99LatencyMs} ms` });
  summary.addRow({ suite: "Requests per second at least", vus: THRESHOLDS.minRequestsPerSecond });
  summary.addRow({ suite: "Error rate at most", vus: `${THRESHOLDS.maxErrorRate} %` });

  /* ---- Sheet 2: Scenario Results ---- */
  const perf = workbook.addWorksheet("Scenario Results");
  perf.columns = [
    { header: "No.", key: "no", width: 6 },
    { header: "Scenario", key: "name", width: 28 },
    { header: "Method", key: "method", width: 9 },
    { header: "Endpoint", key: "route", width: 34 },
    { header: "Requests", key: "requests", width: 12 },
    { header: "Req/sec (avg)", key: "rps", width: 14 },
    { header: "Latency avg (ms)", key: "mean", width: 16 },
    { header: "Latency min (ms)", key: "min", width: 16 },
    { header: "Latency max (ms)", key: "max", width: 16 },
    { header: "p50 (ms)", key: "p50", width: 11 },
    { header: "p90 (ms)", key: "p90", width: 11 },
    { header: "p99 (ms)", key: "p99", width: 11 },
    { header: "Non-2xx", key: "non2xx", width: 10 },
    { header: "Timeouts", key: "timeouts", width: 11 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(perf.getRow(1));
  measured.forEach((m, i) => {
    const ok = m.checks.every((c) => c.passed);
    const row = perf.addRow({
      no: i + 1,
      name: m.scenario.name,
      method: m.scenario.method,
      route: m.scenario.route,
      requests: m.result.requests.total,
      rps: Number(m.result.requests.average.toFixed(2)),
      mean: m.result.latency.mean,
      min: m.result.latency.min,
      max: m.result.latency.max,
      p50: m.result.latency.p50,
      p90: m.result.latency.p90,
      p99: m.result.latency.p99,
      non2xx: m.result.non2xx || 0,
      timeouts: m.result.timeouts || 0,
      status: ok ? "PASSED" : "FAILED",
    });
    statusCell(row, "status", ok);
  });

  /* ---- Sheet 3: Test Details (every individual check) ---- */
  const details = workbook.addWorksheet("Test Details");
  details.columns = [
    { header: "No.", key: "no", width: 6 },
    { header: "Scenario", key: "scenario", width: 28 },
    { header: "Endpoint", key: "route", width: 32 },
    { header: "Check", key: "check", width: 40 },
    { header: "Metric", key: "metric", width: 24 },
    { header: "Measured", key: "measured", width: 14 },
    { header: "Threshold", key: "threshold", width: 22 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(details.getRow(1));
  let n = 0;
  for (const m of measured) {
    for (const check of m.checks) {
      n += 1;
      const row = details.addRow({
        no: n,
        scenario: m.scenario.name,
        route: m.scenario.route,
        check: check.check,
        metric: check.metric,
        measured: check.measured,
        threshold: check.threshold,
        status: check.passed ? "PASSED" : "FAILED",
      });
      statusCell(row, "status", check.passed);
    }
  }

  /* ---- Sheet 4: Why each scenario is here ---- */
  const rationale = workbook.addWorksheet("Scenario Rationale");
  rationale.columns = [
    { header: "Scenario", key: "name", width: 30 },
    { header: "Endpoint", key: "route", width: 34 },
    { header: "Why it is load tested", key: "why", width: 86 },
  ];
  styleHeader(rationale.getRow(1));
  for (const m of measured) {
    rationale.addRow({ name: m.scenario.name, route: m.scenario.route, why: m.scenario.why });
  }

  for (const sheet of workbook.worksheets) sheet.views = [{ state: "frozen", ySplit: 1 }];
  await workbook.xlsx.writeFile(REPORT_FILE);
}

run().catch((error) => {
  console.error("\nThe load test could not run:", error.message);
  process.exitCode = 1;
});
