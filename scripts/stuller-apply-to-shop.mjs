// Applies Stuller prices and photo galleries to products that already exist in the shop.
//
//   node scripts/stuller-apply-to-shop.mjs <map.json>            dry run (changes nothing, prints a before/after)
//   node scripts/stuller-apply-to-shop.mjs <map.json> --apply    writes the changes in one transaction
//
// <map.json> lists which shop product matches which Stuller style:
//   [{ "category": "womens-anniversary-band", "handle": "seven-stone-natural-diamond-anniversary-band",
//      "baseSku": "126652:120:P" }, ...]
// "category" is the folder of the Stuller export (<STULLER_DATA_DIR>/<category>/products.csv, written by
// stuller_variants.php); "baseSku" is the BaseSku column of that file.
//
// For every variant of the shop product whose Color (the metal) also exists at Stuller it sets
//   price           = Stuller price x 1.5 (+ $450 for 18K, + $650 for platinum), 2 decimals
//   image_url       = the first Stuller photo of that metal
//   gallery_urls    = all Stuller photos of that metal (the product page shows these when the metal is picked)
// and then products.price = the lowest variant price. SKUs, titles, stock and everything else are left alone.
// 18K White/Yellow/Rose, which Stuller does not offer for these styles, = the same color's 14K shop price
// + $450, with that color's 14K photos. Any other metal Stuller lacks is left exactly as it is and listed.
//
// Environment: DATABASE_URL (or DATABASE_URL_FILE), STULLER_DATA_DIR (default ./data next to this file or
// ../data), APP_DIR (the app folder whose node_modules hold pg and papaparse; default: this project).

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = process.env.APP_DIR || path.join(here, "..");
const require = createRequire(path.join(appDir, "package.json"));
const pg = require("pg");
const Papa = require("papaparse");

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const mapFile = args.find((a) => !a.startsWith("--"));
if (!mapFile) {
  console.error("Usage: node stuller-apply-to-shop.mjs <map.json> [--apply]");
  process.exit(1);
}

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const file = process.env.DATABASE_URL_FILE;
  if (file) return readFileSync(file, "utf8").trim();
  throw new Error("Set DATABASE_URL (or DATABASE_URL_FILE).");
}

const dataDir = process.env.STULLER_DATA_DIR || path.join(here, "data");

// The Stuller price is a cost; the shop sells at the existing markup.
export function shopPrice(stullerPrice, metal) {
  const p = Number(stullerPrice);
  let price = p * 1.5;
  if (/18K/i.test(metal)) price += 450;
  else if (/platinum/i.test(metal)) price += 650;
  return Math.round(price * 100) / 100;
}

const EIGHTEEN_K_EXTRA = 450; // 18K shop price = the same color's 14K shop price + this

const norm = (s) => String(s || "").trim().toLowerCase();

const stullerCache = new Map();
function stullerRows(category) {
  if (!stullerCache.has(category)) {
    const text = readFileSync(path.join(dataDir, category, "products.csv"), "utf8");
    stullerCache.set(category, Papa.parse(text, { header: true, skipEmptyLines: true }).data);
  }
  return stullerCache.get(category);
}

const entries = JSON.parse(readFileSync(mapFile, "utf8"));
const client = new pg.Client({ connectionString: databaseUrl() });
await client.connect();

const report = [];
let changed = 0;

try {
  await client.query("BEGIN");

  for (const entry of entries) {
    const { rows: products } = await client.query("SELECT id, title FROM products WHERE handle = $1", [entry.handle]);
    if (!products.length) {
      report.push(`!! ${entry.handle}: no such product in the shop`);
      continue;
    }
    const product = products[0];

    const byMetal = new Map();
    for (const row of stullerRows(entry.category)) {
      if (row.BaseSku === entry.baseSku) byMetal.set(norm(row.Metal), row);
    }
    if (!byMetal.size) {
      report.push(`!! ${entry.handle}: Stuller ${entry.baseSku} not found in ${entry.category}/products.csv`);
      continue;
    }

    const { rows: variants } = await client.query(
      `SELECT v.id, v.sku, v.price, json_object_agg(o.name, ov.value) AS options
       FROM product_variants v
       JOIN variant_option_values vov ON vov.variant_id = v.id
       JOIN product_option_values ov ON ov.id = vov.option_value_id
       JOIN product_options o ON o.id = ov.option_id
       WHERE v.product_id = $1
       GROUP BY v.id`,
      [product.id]
    );

    const touched = new Map(); // metal -> { n, oldMin, oldMax, newPrice, photos }
    const untouched = new Set();
    for (const v of variants) {
      const metal = v.options?.Color;
      let source = byMetal.get(norm(metal));
      let price;
      if (source) {
        price = shopPrice(source.Price, source.Metal);
      } else {
        // Stuller does not sell these styles in 18K: price it as the same color in 14K + $450 and
        // show that color's 14K photos (the two look the same).
        const eighteen = /^18K\s+(White|Yellow|Rose)\s+Gold$/i.exec(String(metal || "").trim());
        const fourteen = eighteen && byMetal.get(norm("14K " + eighteen[1] + " Gold"));
        if (!fourteen) {
          untouched.add(metal || "(no Color option)");
          continue;
        }
        source = fourteen;
        price = Math.round((shopPrice(fourteen.Price, fourteen.Metal) + EIGHTEEN_K_EXTRA) * 100) / 100;
      }
      const photos = String(source.ImageUrls || "")
        .split(" | ")
        .map((u) => u.trim())
        .filter(Boolean);
      if (!photos.length || !Number.isFinite(price)) {
        untouched.add(`${metal} (Stuller row has no price or photos)`);
        continue;
      }
      if (apply) {
        await client.query(
          "UPDATE product_variants SET price = $2, image_url = $3, gallery_urls = $4::text[], updated_at = now() WHERE id = $1",
          [v.id, price, photos[0], photos]
        );
      }
      changed += 1;
      const t = touched.get(metal) || { n: 0, oldMin: Infinity, oldMax: -Infinity, newPrice: price, photos: photos.length };
      const old = Number(v.price);
      t.n += 1;
      t.oldMin = Math.min(t.oldMin, old);
      t.oldMax = Math.max(t.oldMax, old);
      touched.set(metal, t);
    }

    if (apply && touched.size) {
      await client.query(
        "UPDATE products SET price = (SELECT MIN(price) FROM product_variants WHERE product_id = $1), updated_at = now() WHERE id = $1",
        [product.id]
      );
    }

    report.push(`${entry.handle}  <- Stuller ${entry.baseSku}`);
    for (const [metal, t] of touched) {
      report.push(`   ${metal}: ${t.n} variants, price ${t.oldMin}-${t.oldMax} -> ${t.newPrice}, ${t.photos} photos`);
    }
    if (untouched.size) report.push(`   left as is: ${[...untouched].join(", ")}`);
  }

  if (apply) await client.query("COMMIT");
  else await client.query("ROLLBACK");
} catch (error) {
  await client.query("ROLLBACK");
  console.error(`ERROR ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

console.log(report.join("\n"));
console.log(`\n${apply ? "APPLIED" : "DRY RUN (nothing written)"}: ${changed} variants ${apply ? "updated" : "would be updated"}.`);
