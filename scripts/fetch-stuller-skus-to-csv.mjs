// scripts/fetch-stuller-skus-to-csv.mjs
// Run with: node scripts/fetch-stuller-skus-to-csv.mjs
// Requires env vars STULLER_USER and STULLER_PASS (don't hardcode them here)
//
// Pulls full product data for the given list of Stuller SKUs in one batch
// call and writes it straight out as a CSV (no input file needed).

const SKUS = [
  "126652:120:P",
  "126685:104:P",
  "126683:106:P",
  "126648:102:P",
  "689066:601:P",
  "689039:601:P",
  "126605:101:P",
  "126577:114:P",
  "126609:100:P",
  "126589:103:P",
];

const OUTPUT_CSV = "stuller-products.csv";

const username = process.env.STULLER_USER;
const password = process.env.STULLER_PASS;
if (!username || !password) {
  console.error("Set STULLER_USER and STULLER_PASS environment variables first.");
  process.exit(1);
}
const auth = Buffer.from(`${username}:${password}`).toString("base64");

const res = await fetch("https://api.stuller.com/v2/products", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
  body: JSON.stringify({ Include: ["All"], Sku: SKUS }),
});

if (!res.ok) {
  console.error(`Request failed: ${res.status} ${res.statusText}`);
  console.error(await res.text());
  process.exit(1);
}

const data = await res.json();
const products = data.Products ?? [];
console.log(`Stuller returned ${products.length} of ${SKUS.length} requested SKUs.`);

function getDescriptiveValue(product, nameRegex) {
  const elements = product?.DescriptiveElementGroup?.DescriptiveElements ?? [];
  const hit = elements.find((e) => nameRegex.test(e.Name ?? ""));
  return hit?.DisplayValue ?? hit?.Value ?? "";
}

function getDefaultPrice(product) {
  const opts = product?.ConfigurationModel?.RingSizeOptions ?? [];
  const stocked = opts.find((o) => o.IsStockedSize) ?? opts[0];
  return stocked?.Price?.Value ?? "";
}

function csvField(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const header = [
  "sku",
  "description",
  "short_description",
  "status",
  "quality",
  "diamond_ctw",
  "price",
  "currency",
  "image_url",
];

const rows = SKUS.map((sku) => {
  const p = products.find((x) => x.SKU === sku);
  if (!p) {
    console.warn(`No data returned for ${sku}`);
    return [sku, "", "", "NOT_FOUND", "", "", "", "", ""];
  }
  const images = (p.Images ?? []).map((i) => i.FullUrl).filter(Boolean).join(";");
  return [
    p.SKU,
    p.Description ?? "",
    p.ShortDescription ?? "",
    p.Status ?? "",
    getDescriptiveValue(p, /quality/i),
    getDescriptiveValue(p, /ctw|diamond.*weight/i),
    getDefaultPrice(p),
    "USD",
    images,
  ];
});

const lines = [header.map(csvField).join(",")];
for (const r of rows) lines.push(r.map(csvField).join(","));

const fs = await import("node:fs/promises");
await fs.writeFile(OUTPUT_CSV, lines.join("\n"), "utf8");
console.log(`Wrote ${OUTPUT_CSV}`);
