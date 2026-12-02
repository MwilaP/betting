import "dotenv/config";
import { importKaggleDirectory, DEFAULT_KAGGLE_CUTOFF } from "../server/dataLayer/kaggleImporter.js";
import { invalidateFeatureStore, rebuildRollingFeaturesMaterialized } from "../server/dataLayer/featureStore.js";
import { runDataQualityAudit } from "../server/dataLayer/dataValidator.js";

const args = process.argv.slice(2);
const dirPath = args.find((a) => !a.startsWith("--"));
const cutoffArg = args.find((a) => a.startsWith("--cutoff="));
const cutoffDate = cutoffArg ? cutoffArg.split("=")[1] : DEFAULT_KAGGLE_CUTOFF;

if (!dirPath) {
  console.error("Usage: npm run import:kaggle -- <path-to-kaggle-csv-folder> [--cutoff=2026-06-12]");
  process.exit(1);
}

const report = await importKaggleDirectory({
  dirPath,
  cutoffDate,
  onCompleted: async () => {
    invalidateFeatureStore();
    rebuildRollingFeaturesMaterialized(3000);
    runDataQualityAudit();
  },
});

console.log(JSON.stringify(report, null, 2));
