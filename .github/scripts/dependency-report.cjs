/**
 * Turns `npm audit --json` output into a readable dependency report.
 *
 * Reads whatever the audit actually found. An empty advisory list produces a
 * report that says so, rather than a reassuring summary nobody checked.
 */
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..", "..");
const RESULTS_DIR = path.join(ROOT, "Vulnerability Test Results");

const SOURCES = [
  { label: "Server (backend/package.json)", file: "server-audit.json" },
  { label: "Web app (package.json)", file: "web-audit.json" },
];

const SEVERITY_ORDER = ["critical", "high", "moderate", "low", "info"];

function readAudit(file) {
  const full = path.join(RESULTS_DIR, file);
  if (!fs.existsSync(full)) return null;
  try {
    return JSON.parse(fs.readFileSync(full, "utf8"));
  } catch {
    // npm writes a human error into the file when the audit itself fails.
    return null;
  }
}

/** npm v7+ reports advisories under `vulnerabilities`, keyed by package name. */
function summarise(audit) {
  if (!audit) return null;
  const vulnerabilities = audit.vulnerabilities ?? {};
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0]));
  const rows = [];

  for (const [name, entry] of Object.entries(vulnerabilities)) {
    const severity = String(entry.severity ?? "info").toLowerCase();
    if (counts[severity] !== undefined) counts[severity] += 1;
    const via = Array.isArray(entry.via)
      ? entry.via.map((v) => (typeof v === "string" ? v : v.title ?? v.name ?? "")).filter(Boolean)
      : [];
    rows.push({
      name,
      severity,
      range: entry.range ?? "",
      direct: entry.isDirect === true,
      fixAvailable: entry.fixAvailable === true
        || (entry.fixAvailable && typeof entry.fixAvailable === "object"),
      title: via[0] ?? "",
    });
  }

  rows.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  return { counts, rows, total: rows.length };
}

function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const sections = [];
  let grandTotal = 0;

  for (const source of SOURCES) {
    const audit = readAudit(source.file);
    const summary = summarise(audit);

    if (!summary) {
      sections.push(`## ${source.label}\n\nNo usable audit output was produced for this package.\n`);
      continue;
    }

    grandTotal += summary.total;

    const table = summary.total === 0
      ? "No known advisories against the installed dependency tree.\n"
      : [
          "| Package | Severity | Vulnerable range | Direct | Fix available | Advisory |",
          "| :--- | :--- | :--- | :---: | :---: | :--- |",
          ...summary.rows.map((r) =>
            `| \`${r.name}\` | ${r.severity} | ${r.range || "—"} | ${r.direct ? "yes" : "no"} | ${r.fixAvailable ? "yes" : "no"} | ${r.title || "—"} |`),
        ].join("\n") + "\n";

    sections.push(
      `## ${source.label}\n\n` +
      `${summary.total} advisor${summary.total === 1 ? "y" : "ies"} ` +
      `(critical ${summary.counts.critical}, high ${summary.counts.high}, ` +
      `moderate ${summary.counts.moderate}, low ${summary.counts.low}).\n\n${table}`,
    );
  }

  const markdown = `# Dependency Report — SKILL LINK

Generated ${new Date().toISOString()} from \`npm audit\`.

${grandTotal === 0
  ? "No known advisories across either dependency tree at the time of this run."
  : `${grandTotal} advisories in total across the scanned packages. Severities are npm's own.`}

A note on reading this: an advisory against a build-time or test-time package
is not the same risk as one against something the server loads at runtime. The
\`Direct\` column says whether this project asks for the package itself or
inherits it from something else, which is usually the difference between "bump
a version" and "wait for an upstream release".

${sections.join("\n")}
`;

  fs.writeFileSync(path.join(RESULTS_DIR, "dependency-report.md"), markdown, "utf8");
  console.log(`Dependency report written: ${path.join(RESULTS_DIR, "dependency-report.md")}`);
  console.log(`  ${grandTotal} advisories across ${SOURCES.length} package trees`);
}

try {
  main();
} catch (error) {
  console.error("Could not build the dependency report:", error.message);
  process.exitCode = 1;
}
