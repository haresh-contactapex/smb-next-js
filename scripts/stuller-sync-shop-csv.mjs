// Nightly job step: writes data/<category>/products.csv in the shop's own import format (the same file the
// admin Export page produces), with Stuller prices and photo galleries filled in. You import it by hand.
//
//   node --no-warnings stuller-sync-shop-csv.mjs
//
// The shop products come from the app's own export code (public_html/src/lib), so every column, option and
// SKU is exactly what the admin would export; the Stuller data comes from raw/<category>/products.csv (written
// by stuller_variants.php). The database is only READ: the connection is opened read-only and the job refuses
// to run if that cannot be confirmed. A category that fails keeps its previous products.csv.
//
// Environment (all optional): APP_DIR (~/public_html), DATABASE_URL or DATABASE_URL_FILE (~/.smb-database-url),
// STULLER_RAW_DIR (./raw), STULLER_DATA_DIR (./data, where the shop-format files go), STULLER_MAP (./stuller-map.json)

import { createRequire, register } from "node:module";
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyStuller, expandBandSizes, sortVariantRows } from "./stuller-overlay.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = process.env.APP_DIR || path.join(os.homedir(), "public_html");
const rawDir = process.env.STULLER_RAW_DIR || path.join(here, "raw");
const outDir = process.env.STULLER_DATA_DIR || path.join(here, "data");
const mapFile = process.env.STULLER_MAP || path.join(here, "stuller-map.json");

if (!process.env.DATABASE_URL) {
  const file = process.env.DATABASE_URL_FILE || path.join(os.homedir(), ".smb-database-url");
  process.env.DATABASE_URL = readFileSync(file, "utf8").trim();
}
process.env.PGOPTIONS = "-c default_transaction_read_only=on";

register(pathToFileURL(path.join(here, "stuller-loader.mjs")).href, {
  parentURL: import.meta.url,
  data: { srcDir: path.join(appDir, "src") },
});
const lib = (name) => pathToFileURL(path.join(appDir, "src", "lib", name)).href;
const { sqlQuery } = await import(lib("db.js"));
const { listProducts } = await import(lib("products.js"));
const { exportProductRows } = await import(lib("productExport.js"));
const { buildCsvColumns } = await import(lib("shared/productExportCsv.js"));
const Papa = createRequire(path.join(appDir, "package.json"))("papaparse");

const guard = await sqlQuery("SELECT current_setting('default_transaction_read_only') AS v", []);
if (!guard.length || guard[0].v !== "on") {
  console.error("Refusing to run: the database connection is not read-only.");
  process.exit(2);
}

const stullerCache = new Map();
function getStullerRows(folder) {
  if (!stullerCache.has(folder)) {
    const text = readFileSync(path.join(rawDir, folder, "products.csv"), "utf8");
    stullerCache.set(folder, Papa.parse(text, { header: true, skipEmptyLines: true }).data);
  }
  return stullerCache.get(folder);
}

const csvField = (value) => {
  const str = String(value ?? "");
  return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
};

const entries = JSON.parse(readFileSync(mapFile, "utf8"));
const folders = [...new Set(entries.map((e) => e.category))];
const products = await listProducts(null);
const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
let failed = 0;

for (const folder of folders) {
  try {
    const folderEntries = new Map(entries.filter((e) => e.category === folder).map((e) => [e.handle, e]));
    // Every product of the shop categories the mapped products belong to (unmapped ones are copied unchanged).
    const labels = new Set(products.filter((p) => folderEntries.has(p.handle)).map((p) => p.category));
    const picked = products.filter((p) => labels.has(p.category)).sort((a, b) => a.category.localeCompare(b.category));
    if (!picked.length) throw new Error("no shop products found");

    const { rows, attributeCount } = await exportProductRows(picked.map((p) => p.id));
    const { report, changedVariants } = applyStuller(rows, folderEntries, getStullerRows);
    if (!changedVariants) throw new Error("no variant matched a Stuller metal, nothing written");
    const sortedRows = sortVariantRows(rows); // metals in the shop's order, band sizes 5 to 10

    const columns = buildCsvColumns(Math.max(1, attributeCount || 1));
    if (!columns.includes("variant_gallery_urls")) columns.splice(columns.indexOf("variant_image_url") + 1, 0, "variant_gallery_urls");
    const lines = [columns.join(","), ...sortedRows.map((r) => columns.map((c) => csvField(r[c])).join(","))];

    const dir = path.join(outDir, folder);
    mkdirSync(dir, { recursive: true });
    const target = path.join(dir, "products.csv");
    writeFileSync(target + ".tmp", lines.join("\r\n") + "\r\n", "utf8");
    renameSync(target + ".tmp", target);

    // The Stuller file gets one row per metal and band size (5 to 10), as the shop sells them.
    const rawFile = path.join(rawDir, folder, "products.csv");
    const rawParsed = Papa.parse(readFileSync(rawFile, "utf8").replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true });
    const expanded = expandBandSizes(rawParsed.meta.fields, rawParsed.data);
    if (expanded.rows !== rawParsed.data) {
      const rawCsv = Papa.unparse({ fields: expanded.fields, data: expanded.rows.map((r) => expanded.fields.map((f) => r[f] ?? "")) }, { newline: "\r\n" });
      writeFileSync(rawFile + ".tmp", rawCsv + "\r\n", "utf8");
      renameSync(rawFile + ".tmp", rawFile);
      stullerCache.delete(folder);
    }

    console.log(stamp() + " " + folder + ": " + rows.length + " rows, " + changedVariants + " variants updated -> " + target);
    for (const line of report) if (line.startsWith("!!") || line.includes("not in the map") || line.includes("left as is")) console.log("   " + line.trim());
  } catch (err) {
    failed += 1;
    console.error(stamp() + " " + folder + ": FAILED, kept the previous file. " + err.message);
  }
}

process.exit(failed ? 1 : 0);
