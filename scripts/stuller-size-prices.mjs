// Gives each base-metal row (14K gold, titanium, cobalt, ...; not 18K or platinum, which are priced from 14K) of a Stuller raw file (the products.csv written by stuller_variants.php) its real price per band
// size, for the categories whose bands Stuller sells as one SKU per size (womens-classic-band, contemporary-metal-bands).
//
//   node --env-file=.env.stuller.local scripts/stuller-size-prices.mjs <raw products.csv> [<out.csv>] [--deals]
//
// For a classic band Stuller has no sizing charge: every size is its own product ("5977:783:P" is size 5,
// "5977:784:P" size 5.5, ...), with its own price. Some series put the size in the series name instead
// (IR6.5, IR7, ...) and a size can sit at an odd SKU number (14K White 5977 size 9.5 is 5977:100:P). So the
// sizes are found by description: the same text as the row's SKU, only the size changes. The result goes in the
// SizePrices column ("5=549.87|5.5=562.09|..."); a size Stuller does not sell is left out of it.
//
// --deals: sizes on a Stuller deal take the discounted price the Stuller web site shows (used for classic and contemporary bands).
//
// Stuller's API has no discounted-price field: Price is the list price and DiscountPercent the deal percentage. So
// three columns are written for every row: SizePrices (the price the shop uses: list, or with --deals the discounted
// price of a size on a deal), SizeListPrices (always the list price) and SizeSalePrices (always the price the
// Stuller web site shows: discounted for a size on a deal, else the list price). The overlay turns a list price above
// the used price into the shop's variant_compare_at_price.
//
// Environment: STULLER_USER, STULLER_PASS (Stuller API login), APP_DIR (folder whose node_modules hold papaparse;
// default: this project).

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SIZES = ["5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10"];
const API = "https://api.stuller.com/v2/products";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeClient(user, pass) {
  const auth = "Basic " + Buffer.from(user + ":" + pass).toString("base64");
  return async function post(body) {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await fetch(API, {
          method: "POST",
          headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(body),
        });
        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch {
          // Stuller sometimes answers with an HTML error page; wait and ask again.
        }
      } catch {
        // network hiccup: retry
      }
      await sleep(1500 * (attempt + 1));
    }
    throw new Error("Stuller API did not answer: " + JSON.stringify(body).slice(0, 120));
  };
}

const sizeOf = (d) => /\bSize ([\d.]+)\s*$/.exec(String(d || ""))?.[1];
// "14K White Gold 5 mm ... Flat Band Size 7 " -> "14K White Gold 5 mm ... Flat Band"
const withoutSize = (d) => String(d || "").replace(/\s*\bSize [\d.]+\s*$/, "").trim();
const seriesOf = (p) =>
  (p.DescriptiveElementGroup?.DescriptiveElements || []).find((e) => e.Name === "Series")?.Value || "";

// Every product of one Stuller series, by description. Cached per series.
const seriesCache = new Map();
async function productsOfSeries(post, series) {
  if (seriesCache.has(series)) return seriesCache.get(series);
  const out = [];
  for (let page = 1; ; page++) {
    const res = await post({ Include: ["All"], Series: [series], PageSize: 100, Page: page });
    const list = res.Products || [];
    out.push(...list);
    if (!list.length || page * 100 >= (res.TotalNumberOfProducts || 0)) break;
    await sleep(250);
  }
  seriesCache.set(series, out);
  return out;
}

// Series that can hold the other sizes of a style: its own, "<letters><size>" for every size (Ir5, Ir5.5, ...)
// and just the letters.
function candidateSeries(series) {
  const letters = series.replace(/[\d.]+$/, "");
  const list = new Set([series]);
  if (letters) {
    list.add(letters);
    for (const s of SIZES) list.add(letters + s);
  }
  return [...list];
}

// { size -> { sku, price } } for the style of one SKU, sizes 5 to 10. A size sold under two SKUs takes the cheaper
// one and is listed in "duplicates".
export async function findSizePrices(post, sku) {
  const first = await post({ Include: ["All"], SKU: [sku] });
  const anchor = first.Products && first.Products[0];
  if (!anchor) throw new Error("Stuller has no SKU " + sku);
  const root = withoutSize(anchor.Description);
  const prices = {};
  const duplicates = [];
  for (const series of candidateSeries(seriesOf(anchor))) {
    for (const p of await productsOfSeries(post, series)) {
      if (withoutSize(p.Description) !== root) continue;
      const size = sizeOf(p.Description);
      if (!SIZES.includes(size)) continue;
      const price = Number(p.Price?.Value);
      if (!(price > 0)) continue;
      const have = prices[size];
      if (have && have.sku === p.SKU) continue;
      if (have) duplicates.push(size + ": " + have.sku + " " + have.price + " / " + p.SKU + " " + price);
      if (!have || price < have.price) prices[size] = { sku: p.SKU, price, discount: Number(p.DiscountPercent) > 0 ? Number(p.DiscountPercent) : 0 };
    }
  }
  return { prices, duplicates, root };
}

// deals = true: a size on a Stuller deal (DiscountPercent > 0, the price the Stuller web site shows) is written with its
// discount taken off (100 at 20% off -> 80.00); otherwise the list price is written.
export const sizePricesText = (prices, deals = false) =>
  SIZES.filter((s) => prices[s])
    .map((s) => {
      const { price, discount } = prices[s];
      return s + "=" + (deals && discount > 0 ? Math.round(price * (100 - discount)) / 100 : price).toFixed(2);
    })
    .join("|");

// "5=100.00|5.5=100.00|..." with Stuller's list price of every size.
export const sizeListPricesText = (prices) => sizePricesText(prices, false);
// The same with the price the Stuller web site shows: a size on a deal is discounted.
export const sizeSalePricesText = (prices) => sizePricesText(prices, true);

// Fills the SizePrices column of every 14K row of a raw Stuller file. Returns { fields, rows, report }.
export async function fillSizePrices(post, fields, rows, log = () => {}, { deals = false } = {}) {
  const report = [];
  const outFields = [...fields];
  for (const f of ["SizePrices", "SizeListPrices", "SizeSalePrices"]) if (!outFields.includes(f)) outFields.push(f);
  for (const row of rows) {
    if (/^(18K\s+(White|Yellow|Rose)\s+Gold|Platinum)$/i.test(String(row.Metal || "").trim())) {
      row.SizePrices = "";
      row.SizeListPrices = "";
      row.SizeSalePrices = "";
      continue;
    }
    const { prices, duplicates, root } = await findSizePrices(post, row.SKU);
    row.SizePrices = sizePricesText(prices, deals);
    row.SizeListPrices = sizeListPricesText(prices);
    row.SizeSalePrices = sizeSalePricesText(prices);
    const missing = SIZES.filter((s) => !prices[s]);
    const line = row.BaseSku + " | " + row.Metal + " | " + root + ": " + (SIZES.length - missing.length) + "/11 sizes" +
      (missing.length ? ", missing " + missing.join(" ") : "") + (duplicates.length ? ", DUPLICATES " + duplicates.join("; ") : "") +
      (deals ? SIZES.filter((s) => prices[s] && prices[s].discount > 0).map((s) => ", deal " + s + " -" + prices[s].discount + "%").join("") : "");
    report.push(line);
    log(line);
  }
  return { fields: outFields, rows, report };
}

// Command line ---------------------------------------------------------------------------------------------------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const deals = args.includes("--deals");
  const [inFile, outFile] = args.filter((a) => !a.startsWith("--"));
  if (!inFile) {
    console.error("Usage: node --env-file=.env.stuller.local scripts/stuller-size-prices.mjs <raw products.csv> [<out.csv>]");
    process.exit(1);
  }
  if (!process.env.STULLER_USER || !process.env.STULLER_PASS) {
    console.error("Set STULLER_USER and STULLER_PASS (for example with --env-file=.env.stuller.local).");
    process.exit(1);
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const require = createRequire(path.join(process.env.APP_DIR || path.join(here, ".."), "package.json"));
  const Papa = require("papaparse");
  const parsed = Papa.parse(readFileSync(inFile, "utf8").replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true });
  const post = makeClient(process.env.STULLER_USER, process.env.STULLER_PASS);
  const { fields, rows } = await fillSizePrices(post, parsed.meta.fields, parsed.data, console.log, { deals });
  if (outFile) {
    writeFileSync(outFile, Papa.unparse({ fields, data: rows.map((r) => fields.map((f) => r[f] ?? "")) }, { newline: "\n" }), "utf8");
    console.log("Wrote " + rows.length + " rows to " + outFile);
  }
}
