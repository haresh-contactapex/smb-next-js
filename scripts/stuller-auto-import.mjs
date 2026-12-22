// Last step of the Stuller job: imports each freshly built data/<category>/products.csv into the shop, the way the
// admin Import page does with "Update existing products" ticked. Only products listed in the map that already
// exist in the shop are touched; nothing is created or deleted.
//
//   node --no-warnings stuller-auto-import.mjs [--apply] [--since=<unix seconds>]
//
// It writes only with --apply, or when a file named auto-import.on sits next to this script (delete the file to
// switch the automatic import off). Otherwise it is a dry run: same report, everything rolled back.
// --since skips a products.csv older than that, i.e. one the current run did not rebuild.
// A product whose new price is more than 3 times higher or lower than the shop's is skipped and reported.
// Every change that is written is appended (old -> new) to auto-import-changes.log.
//
// Environment (all optional): APP_DIR (~/public_html), DATABASE_URL or DATABASE_URL_FILE (~/.smb-database-url),
// STULLER_DATA_DIR (./data), STULLER_MAP (./stuller-map.json)

import { createRequire, register } from "node:module";
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MAX_PRICE_FACTOR = 3;

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = process.env.APP_DIR || path.join(os.homedir(), "public_html");
const dataDir = process.env.STULLER_DATA_DIR || path.join(here, "data");
const mapFile = process.env.STULLER_MAP || path.join(here, "stuller-map.json");
const apply = process.argv.includes("--apply") || existsSync(path.join(here, "auto-import.on"));
const since = Number(process.argv.find((a) => a.startsWith("--since="))?.slice(8) || 0);

if (!process.env.DATABASE_URL) {
  const file = process.env.DATABASE_URL_FILE || path.join(os.homedir(), ".smb-database-url");
  process.env.DATABASE_URL = readFileSync(file, "utf8").trim();
}

register(pathToFileURL(path.join(here, "stuller-loader.mjs")).href, {
  parentURL: import.meta.url,
  data: { srcDir: path.join(appDir, "src") },
});
const lib = (name) => pathToFileURL(path.join(appDir, "src", "lib", name)).href;
const { sql, withTransaction } = await import(lib("db.js"));
const { importProductsFromCsv } = await import(lib("productImport.js"));
const Papa = createRequire(path.join(appDir, "package.json"))("papaparse");

const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const say = (line) => console.log(`${stamp()} ${line}`);

// What the import can change, per product, for the report and the change log.
async function snapshot(handles) {
  const products = await sql`
    SELECT p.handle, p.title, p.price,
      (SELECT string_agg(url, ' ' ORDER BY position) FROM product_media m WHERE m.product_id = p.id) AS photos
    FROM products p WHERE p.handle = ANY(${handles})
  `;
  const variants = await sql`
    SELECT p.handle, v.sku, v.price, v.compare_at_price, v.image_url, array_to_string(v.gallery_urls, ' ') AS gallery
    FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.handle = ANY(${handles})
  `;
  return new Map([
    ...products.map((p) => [p.handle, p]),
    ...variants.map((v) => [`${v.handle} ${v.sku}`, v]),
  ]);
}

function differences(before, after) {
  const lines = [];
  for (const [key, row] of after) {
    for (const [field, value] of Object.entries(row)) {
      const old = before.get(key)?.[field];
      if (String(old ?? "") !== String(value ?? "")) lines.push(`${key} | ${field}: ${old ?? ""} -> ${value ?? ""}`);
    }
  }
  return lines;
}

// Handles whose new price is implausibly far from the shop's: a supplier or file glitch, not a price change.
function suspicious(rows, shop) {
  const bad = new Map();
  for (const row of rows) {
    const old = Number(shop.get(`${row.handle} ${row.variant_sku}`)?.price);
    const next = Number(row.variant_price);
    if (old > 0 && next > 0 && (next > old * MAX_PRICE_FACTOR || next < old / MAX_PRICE_FACTOR)) {
      bad.set(row.handle, `${row.variant_sku}: ${old} -> ${next}`);
    }
  }
  return bad;
}

const entries = JSON.parse(readFileSync(mapFile, "utf8"));
let failed = 0;

for (const folder of new Set(entries.map((e) => e.category))) {
  try {
    const file = path.join(dataDir, folder, "products.csv");
    if (!existsSync(file) || statSync(file).mtimeMs / 1000 < since) {
      say(`${folder}: no new products.csv, not imported`);
      continue;
    }
    const parsed = Papa.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true });
    const mapped = entries.filter((e) => e.category === folder).map((e) => e.handle);
    const shop = await snapshot(mapped);

    const bad = suspicious(parsed.data.filter((r) => shop.has(r.handle)), shop);
    for (const [handle, detail] of bad) say(`!! ${handle}: skipped, price changes more than ${MAX_PRICE_FACTOR}x (${detail})`);

    const rows = parsed.data.filter((r) => mapped.includes(r.handle) && shop.has(r.handle) && !bad.has(r.handle));
    if (!rows.length) {
      say(`${folder}: nothing to import`);
      continue;
    }
    const handles = [...new Set(rows.map((r) => r.handle))];
    const csv = Papa.unparse(rows, { columns: parsed.meta.fields });
    const before = await snapshot(handles);

    let summary;
    let changes;
    const run = async () => {
      summary = await importProductsFromCsv(csv, { updateExisting: true });
      changes = differences(before, await snapshot(handles));
    };
    if (apply) await run();
    else {
      // The same import inside a transaction that is thrown away.
      const rollback = new Error("dry run");
      await withTransaction(async () => {
        await run();
        throw rollback;
      }).catch((error) => {
        if (error !== rollback) throw error;
      });
    }

    say(`${folder}: ${apply ? "" : "DRY RUN, "}${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.failed.length} failed, ${changes.length} values ${apply ? "changed" : "would change"}`);
    for (const f of summary.failed) say(`!! ${f.title || f.sku}: ${f.error}`);
    for (const warning of summary.warnings) say(`!! ${warning}`);
    // A dry run shows what would change, so it can be checked before the import is switched on.
    if (!apply) for (const change of changes.slice(0, 40)) console.log("   " + change.slice(0, 200));
    if (apply && changes.length) {
      appendFileSync(path.join(here, "auto-import-changes.log"), changes.map((c) => `${stamp()} ${c}\n`).join(""));
    }
    failed += summary.failed.length;
  } catch (error) {
    failed += 1;
    console.error(`${stamp()} ${folder}: import FAILED. ${error.message}`);
  }
}

process.exit(failed ? 1 : 0);
