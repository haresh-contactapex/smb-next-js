// Writes a shop-format product CSV (the same columns the admin exports and imports) with Stuller prices
// and photo galleries filled in, for review before importing it. Nothing is written to the database.
//
//   node scripts/stuller-to-shop-csv.mjs <shop-export.csv> <map.json> <out.csv> [--keep-prices]
//
// <shop-export.csv> is an export from the admin Products > Export page (one or more categories).
// <map.json> is the handle -> Stuller style map (stuller-map.json):
//   [{ "category": "womens-anniversary-band", "handle": "...", "baseSku": "126652:120:P", "colors": {...} }, ...]
// "category" is the Stuller data folder (<STULLER_DATA_DIR>/<category>/products.csv, as written by
// stuller_variants.php). The pricing and photo rules are in stuller-overlay.mjs. Products that are not in the
// map are copied unchanged. --keep-prices changes only the photos.
//
// The nightly job (stuller-sync-shop-csv.mjs) does the same thing without an export, reading the products
// from the database instead.
//
// Environment: STULLER_DATA_DIR (default ./data next to this file), APP_DIR (folder whose node_modules hold
// papaparse; default: this project).

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyStuller, sortVariantRows } from "./stuller-overlay.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = process.env.APP_DIR || path.join(here, "..");
const require = createRequire(path.join(appDir, "package.json"));
const Papa = require("papaparse");

const [exportFile, mapFile, outFile] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!exportFile || !mapFile || !outFile) {
  console.error("Usage: node stuller-to-shop-csv.mjs <shop-export.csv> <map.json> <out.csv> [--keep-prices]");
  process.exit(1);
}

const dataDir = process.env.STULLER_DATA_DIR || path.join(here, "data");
const stullerCache = new Map();
function getStullerRows(category) {
  if (!stullerCache.has(category)) {
    const text = readFileSync(path.join(dataDir, category, "products.csv"), "utf8");
    stullerCache.set(category, Papa.parse(text, { header: true, skipEmptyLines: true }).data);
  }
  return stullerCache.get(category);
}

const parsed = Papa.parse(readFileSync(exportFile, "utf8").replace(/^\uFEFF/, ""), {
  header: true,
  skipEmptyLines: true,
});
const header = [...parsed.meta.fields];
if (!header.includes("variant_gallery_urls")) {
  const at = header.indexOf("variant_image_url");
  header.splice(at === -1 ? header.length : at + 1, 0, "variant_gallery_urls");
}
const rows = parsed.data;

const entries = new Map(JSON.parse(readFileSync(mapFile, "utf8")).map((e) => [e.handle, e]));
const { report, changedVariants } = applyStuller(rows, entries, getStullerRows, {
  keepPrices: process.argv.includes("--keep-prices"),
});

const csv = Papa.unparse({ fields: header, data: sortVariantRows(rows).map((r) => header.map((h) => r[h] ?? "")) }, { newline: "\n" });
writeFileSync(outFile, csv, "utf8"); // no BOM, LF line ends: the same as the admin export
console.log(report.join("\n"));
console.log("\nWrote " + rows.length + " rows (" + changedVariants + " variants updated) to " + outFile);
