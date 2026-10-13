/**
 * Turns Vitest's JSON output into the Excel report the pipeline publishes.
 *
 * It reads results — it does not invent them. If the JSON says a test failed,
 * the row says FAILED and the summary counts it. If the file is missing, this
 * exits loudly rather than writing a report full of green rows.
 */
const ExcelJS = require("exceljs");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..", "..");
const INPUT = path.join(ROOT, "functional-results.json");
const OUT_DIR = path.join(ROOT, "reports");
const OUT_FILE = path.join(OUT_DIR, "Functional_Test_Report.xlsx");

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

/** Vitest nests suites; this flattens to one row per assertion result. */
function flatten(report) {
  const rows = [];
  for (const file of report.testResults ?? []) {
    const suiteName = path.relative(ROOT, file.name ?? "").replace(/\\/g, "/");
    for (const assertion of file.assertionResults ?? []) {
      rows.push({
        suite: suiteName,
        category: (assertion.ancestorTitles ?? []).join(" › ") || "(top level)",
        name: assertion.title ?? assertion.fullName ?? "(unnamed)",
        status: assertion.status === "passed" ? "PASSED"
          : assertion.status === "failed" ? "FAILED"
          : "SKIPPED",
        seconds: Number(((assertion.duration ?? 0) / 1000).toFixed(3)),
        error: (assertion.failureMessages ?? []).join(" | ").split("\n")[0] || null,
      });
    }
  }
  return rows;
}

async function main() {
  if (!fs.existsSync(INPUT)) {
    console.error(`No Vitest JSON at ${INPUT}. Run the suite with --reporter=json first.`);
    process.exitCode = 1;
    return;
  }

  const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
  const rows = flatten(report);
  if (!rows.length) {
    console.error("The Vitest JSON carried no test results.");
    process.exitCode = 1;
    return;
  }

  const passed = rows.filter((r) => r.status === "PASSED");
  const failed = rows.filter((r) => r.status === "FAILED");
  const startedAt = new Date(report.startTime ?? Date.now());
  const finishedAt = new Date((report.startTime ?? Date.now()) + rows.reduce((s, r) => s + r.seconds * 1000, 0));

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SKILL LINK QA Automation";
  workbook.created = new Date();

  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { header: "Test Suite", key: "suite", width: 48 },
    { header: "Total Tests", key: "total", width: 13 },
    { header: "Passed", key: "passed", width: 11 },
    { header: "Failed", key: "failed", width: 11 },
    { header: "Pass Rate %", key: "rate", width: 13 },
    { header: "Duration (sec)", key: "duration", width: 15 },
    { header: "Start Time", key: "start", width: 26 },
    { header: "End Time", key: "end", width: 26 },
  ];
  styleHeader(summary.getRow(1));
  summary.addRow({
    suite: "SKILL LINK API — Functional Test Suite",
    total: rows.length,
    passed: passed.length,
    failed: failed.length,
    rate: Number(((passed.length / rows.length) * 100).toFixed(2)),
    duration: Number(((finishedAt - startedAt) / 1000).toFixed(2)),
    start: startedAt.toISOString(),
    end: finishedAt.toISOString(),
  });

  summary.addRow({});
  styleHeader(summary.addRow({ suite: "File", total: "Total", passed: "Passed", failed: "Failed", rate: "Pass Rate %" }));
  for (const suiteName of [...new Set(rows.map((r) => r.suite))]) {
    const inSuite = rows.filter((r) => r.suite === suiteName);
    const ok = inSuite.filter((r) => r.status === "PASSED").length;
    summary.addRow({
      suite: suiteName, total: inSuite.length, passed: ok, failed: inSuite.length - ok,
      rate: Number(((ok / inSuite.length) * 100).toFixed(2)),
    });
  }

  const passedSheet = workbook.addWorksheet("Passed Tests");
  passedSheet.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "Category", key: "category", width: 40 },
    { header: "Test Name", key: "name", width: 72 },
    { header: "Time (sec)", key: "seconds", width: 12 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(passedSheet.getRow(1));
  passed.forEach((r, i) => {
    const row = passedSheet.addRow({ no: i + 1, category: r.category, name: r.name, seconds: r.seconds, status: "PASSED" });
    row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: PASS_FILL } };
    row.getCell("status").font = { color: { argb: "FF15803D" }, bold: true };
  });

  const failedSheet = workbook.addWorksheet("Failed Tests");
  failedSheet.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "Category", key: "category", width: 36 },
    { header: "Test Name", key: "name", width: 58 },
    { header: "Error", key: "error", width: 80 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(failedSheet.getRow(1));
  if (!failed.length) {
    failedSheet.addRow({ no: "—", category: "—", name: "No failures in this run.", error: "—", status: "—" });
  } else {
    failed.forEach((r, i) => {
      const row = failedSheet.addRow({ no: i + 1, category: r.category, name: r.name, error: r.error, status: "FAILED" });
      row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FAIL_FILL } };
      row.getCell("status").font = { color: { argb: "FFB91C1C" }, bold: true };
    });
  }

  const details = workbook.addWorksheet("Test Details");
  details.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "File", key: "suite", width: 34 },
    { header: "Category", key: "category", width: 40 },
    { header: "Test Name", key: "name", width: 68 },
    { header: "Status", key: "status", width: 11 },
    { header: "Time (sec)", key: "seconds", width: 12 },
    { header: "Error Details", key: "error", width: 74 },
  ];
  styleHeader(details.getRow(1));
  rows.forEach((r, i) => {
    const row = details.addRow({
      no: i + 1, suite: r.suite, category: r.category, name: r.name,
      status: r.status, seconds: r.seconds,
      error: r.error ?? "None — test passed successfully.",
    });
    const cell = row.getCell("status");
    const ok = r.status === "PASSED";
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ok ? PASS_FILL : FAIL_FILL } };
    cell.font = { color: { argb: ok ? "FF15803D" : "FFB91C1C" }, bold: true };
  });

  for (const sheet of workbook.worksheets) sheet.views = [{ state: "frozen", ySplit: 1 }];
  await workbook.xlsx.writeFile(OUT_FILE);

  console.log(`Functional report written: ${OUT_FILE}`);
  console.log(`  ${rows.length} tests, ${passed.length} passed, ${failed.length} failed`);
}

main().catch((error) => {
  console.error("Could not build the functional report:", error.message);
  process.exitCode = 1;
});
