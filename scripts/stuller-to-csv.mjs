// scripts/stuller-to-csv.mjs
// Run with: node scripts/stuller-to-csv.mjs
// Requires env vars STULLER_USER and STULLER_PASS (don't hardcode them here)
//
// Reads your existing "Women's Anniversary Bands" export CSV, looks up live
// data from the Stuller Products API for each color variant, and writes an
// UPDATED copy of the same CSV with:
//   - price / variant_price recomputed via your markup formula
//   - image_url / variant_image_url replaced with the matching color's Stuller images
//   - attribute3_value / attribute4_value refreshed from Stuller's product data
// Everything else (handle, title, sku, variant_sku, option1/2, category,
// attribute1/2, sizes) is left exactly as it is in your source file.

import fs from "node:fs/promises";

// ---------------------------------------------------------------------------
// 1. CONFIG — fill in the per-color Stuller SKUs for each product (handle).
//    Each is the full "ItemNumber:ConfigId:Finish" SKU you get from that
//    product's own page on stuller.com (the "Item #" shown after picking a
//    Quality). Only list the colors that product actually has in your CSV —
//    leave a color out of the map if Stuller doesn't offer it for that style.
// ---------------------------------------------------------------------------

const INPUT_CSV = "products-export-womens-anniversary-bands-2026-12-02-194657.csv";
const OUTPUT_CSV = "products-export-womens-anniversary-bands-updated.csv";

// handle -> { "<option1_value exactly as it appears in your CSV>": "stuller sku" }
const QUALITY_SKU_MAP = {
  "seven-stone-natural-diamond-anniversary-band": {
    "14K White Gold": "126652:120:P",
    // TODO: add 14K Yellow Gold / 14K Rose Gold / Platinum SKUs
    // (this product has no 18K option per Stuller's own Quality dropdown)
  },
  "floral-inspired-natural-diamond-anniversary-band": {
    "14K White Gold": "126685:104:P",
    // TODO: remaining colors
  },
  "handcrafted-natural-diamond-anniversary-band": {
    "14K White Gold": "126683:106:P",
    // TODO: remaining colors
  },
  "scattered-natural-diamond-anniversary-band": {
    "14K White Gold": "126648:102:P",
    // TODO: remaining colors
  },
  "straight-baguette-diamond-anniversary-band": {
    "14K White Gold": "689066:601:P",
    // TODO: remaining colors
  },
  "dazzling-natural-diamond-anniversary-band": {
    "14K White Gold": "689039:601:P",
    // TODO: remaining colors
  },
  "marquise-diamond-womens-anniversary-band": {
    "14K White Gold": "126605:101:P",
    // TODO: remaining colors
  },
  "cherishable-natural-diamond-anniversary-band": {
    "14K White Gold": "126577:114:P",
    // TODO: remaining colors
  },
  "vintage-natural-diamond-anniversary-band": {
    "14K White Gold": "126609:100:P",
    // TODO: remaining colors
  },
  "double-row-natural-diamond-anniversary-band": {
    "14K White Gold": "126589:103:P",
    // TODO: remaining colors
  },
};

// ---------------------------------------------------------------------------
// 2. Pricing formula
// ---------------------------------------------------------------------------
function applyMarkup(stullerPrice, colorLabel) {
  const p = Number(stullerPrice);
  if (/18K/i.test(colorLabel)) return p * 1.5 + 450;
  if (/Platinum/i.test(colorLabel)) return p * 1.5 + 650;
  return p * 1.5; // 14K White/Yellow/Rose
}

// ---------------------------------------------------------------------------
// 3. Minimal RFC4180 CSV parser/writer (no external deps required)
// ---------------------------------------------------------------------------
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift();
  return { header, rows: rows.filter((r) => r.length > 1 || r[0] !== "") };
}

function csvField(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(header, rows) {
  const lines = [header.map(csvField).join(",")];
  for (const r of rows) lines.push(r.map(csvField).join(","));
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 4. Fetch from Stuller
// ---------------------------------------------------------------------------
const username = process.env.STULLER_USER;
const password = process.env.STULLER_PASS;
if (!username || !password) {
  console.error("Set STULLER_USER and STULLER_PASS environment variables first.");
  process.exit(1);
}
const auth = Buffer.from(`${username}:${password}`).toString("base64");

async function fetchStullerProducts(skus) {
  const res = await fetch("https://api.stuller.com/v2/products", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
    body: JSON.stringify({ Include: ["All"], Sku: skus }),
  });
  if (!res.ok) {
    throw new Error(`Stuller API ${res.status} ${res.statusText}: ${await res.text()}`);
  }
  const data = await res.json();
  const bySku = new Map();
  for (const p of data.Products ?? []) bySku.set(p.SKU, p);
  return bySku;
}

function getDescriptiveValue(product, nameRegex) {
  const groups = product?.DescriptiveElementGroup?.DescriptiveElements ?? [];
  const hit = groups.find((e) => nameRegex.test(e.Name ?? ""));
  return hit?.DisplayValue ?? hit?.Value ?? null;
}

function getDefaultPrice(product) {
  const opts = product?.ConfigurationModel?.RingSizeOptions ?? [];
  const stocked = opts.find((o) => o.IsStockedSize) ?? opts[0];
  return stocked?.Price?.Value ?? null;
}

function getImages(product) {
  return (product?.Images ?? []).map((i) => i.FullUrl).filter(Boolean);
}

// ---------------------------------------------------------------------------
// 5. Main
// ---------------------------------------------------------------------------
const raw = await fs.readFile(INPUT_CSV, "utf8");
const { header, rows } = parseCsv(raw);
const col = Object.fromEntries(header.map((h, i) => [h, i]));

// Collect every SKU we need in one batch call.
const allSkus = [...new Set(
  Object.values(QUALITY_SKU_MAP).flatMap((m) => Object.values(m))
)];
console.log(`Fetching ${allSkus.length} SKUs from Stuller...`);
const bySku = await fetchStullerProducts(allSkus);

let currentHandle = null;
let currentProductData = null; // first color's data, used for the parent row

for (const row of rows) {
  const handle = row[col.handle] || currentHandle;
  if (row[col.handle]) currentHandle = row[col.handle];

  const qualityMap = QUALITY_SKU_MAP[handle];
  const colorLabel = row[col.option1_value];
  if (!qualityMap || !colorLabel) continue;

  const sku = qualityMap[colorLabel];
  if (!sku) {
    console.warn(`No Stuller SKU mapped for ${handle} / ${colorLabel} - leaving row unchanged`);
    continue;
  }
  const product = bySku.get(sku);
  if (!product) {
    console.warn(`Stuller did not return data for ${sku} (${handle} / ${colorLabel})`);
    continue;
  }

  const stullerPrice = getDefaultPrice(product);
  const newPrice = stullerPrice != null ? applyMarkup(stullerPrice, colorLabel).toFixed(2) : null;
  const images = getImages(product);
  const ctw = getDescriptiveValue(product, /ctw|diamond.*weight/i) ?? row[col.attribute3_value];
  const thickness = getDescriptiveValue(product, /thickness|width/i); // often absent on finished pieces

  if (newPrice != null) {
    row[col.variant_price] = newPrice;
    if (row[col.title]) row[col.price] = newPrice; // parent row only
  }
  if (images.length) {
    row[col.variant_image_url] = images[0];
    if (row[col.title]) row[col.image_url] = images.join(";");
  }
  if (row[col.title]) {
    // attribute3/4 only carried on the parent row, matching your sheet's layout
    row[col.attribute3_value] = ctw ?? row[col.attribute3_value];
    if (thickness) row[col.attribute4_value] = thickness;
    // else: Stuller has no thickness/width spec for this SKU - original value kept
  }
}

await fs.writeFile(OUTPUT_CSV, writeCsv(header, rows), "utf8");
console.log(`Wrote ${OUTPUT_CSV}`);
