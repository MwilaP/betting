import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importKaggleDirectory, DEFAULT_KAGGLE_CUTOFF } from "../server/dataLayer/kaggleImporter.js";
import { downloadAndImportFootballDataUk } from "../server/dataLayer/footballDataUkImporter.js";
import { invalidateFeatureStore, rebuildRollingFeaturesMaterialized } from "../server/dataLayer/featureStore.js";
import { getDataHealthReport, runDataQualityAudit } from "../server/dataLayer/dataValidator.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, "..");
const downloadsDir = path.join(rootDir, "server", "data", "downloads");
const kaggleDir = path.join(downloadsDir, "kaggle");
const fdukDir = path.join(downloadsDir, "fduk");

fs.mkdirSync(kaggleDir, { recursive: true });
fs.mkdirSync(fdukDir, { recursive: true });

const forceDownload = process.argv.includes("--force");
const withEvents = process.argv.includes("--with-events");

const R2_BASE = "https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data";
const KAGGLE_FILES = [
  "competitions.csv.gz",
  "clubs.csv.gz",
  "players.csv.gz",
  "player_valuations.csv.gz",
  "games.csv.gz",
  ...(withEvents ? ["game_events.csv.gz", "appearances.csv.gz"] : []),
];

async function downloadFileIfNeeded(url, dest) {
  if (!forceDownload && fs.existsSync(dest) && fs.statSync(dest).size > 256) {
    console.log(`[cached] ${path.basename(dest)}`);
    return;
  }
  console.log(`[downloading] ${url} ...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`[saved] ${path.basename(dest)} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}

console.log("=== Step 1: Downloading Kaggle / Transfermarkt Public R2 Snapshots ===");
for (const fname of KAGGLE_FILES) {
  await downloadFileIfNeeded(`${R2_BASE}/${fname}`, path.join(kaggleDir, fname));
}

console.log("\n=== Step 2: Importing Kaggle Transfermarkt (2018-07-01 .. 2026-06-12) ===");
const kaggleReport = await importKaggleDirectory({
  dirPath: kaggleDir,
  cutoffDate: DEFAULT_KAGGLE_CUTOFF,
  minDate: "2018-07-01",
});
console.log("Kaggle Summary:", JSON.stringify({ counts: kaggleReport.counts, dateRange: kaggleReport.dateRange }, null, 2));

console.log("\n=== Step 3: Downloading & Importing Football-Data.co.uk (6 seasons x 15 leagues) ===");
const fdukReport = await downloadAndImportFootballDataUk({
  cutoffDate: DEFAULT_KAGGLE_CUTOFF,
  cacheDir: fdukDir,
  forceDownload,
});
console.log("Football-Data.co.uk Summary:", JSON.stringify(fdukReport, null, 2));

console.log("\n=== Step 4: Rebuilding Rolling Features & Running Data Quality Audit ===");
invalidateFeatureStore();
const materialized = rebuildRollingFeaturesMaterialized(4000);
runDataQualityAudit();
const health = getDataHealthReport();

console.log(
  "Unified DB Health:",
  JSON.stringify(
    {
      materializedRollingRows: materialized,
      counts: health.counts,
      dateRange: health.dateRange,
      providerBreakdown: health.providerBreakdown,
      statCoverage: health.statCoverage,
      openIssues: health.openIssues.length,
    },
    null,
    2
  )
);
