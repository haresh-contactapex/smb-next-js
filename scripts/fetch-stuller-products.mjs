// scripts/fetch-stuller-products.mjs
// Run with: node scripts/fetch-stuller-products.mjs
// Requires env vars STULLER_USER and STULLER_PASS (don't hardcode them here)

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

const username = process.env.STULLER_USER;
const password = process.env.STULLER_PASS;

if (!username || !password) {
  console.error(
    "Set STULLER_USER and STULLER_PASS environment variables first.",
  );
  process.exit(1);
}

const auth = Buffer.from(`${username}:${password}`).toString("base64");

const res = await fetch("https://api.stuller.com/v2/products", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Basic ${auth}`,
  },
  body: JSON.stringify({
    Include: ["All"],
    Sku: SKUS,
  }),
});

if (!res.ok) {
  console.error(`Request failed: ${res.status} ${res.statusText}`);
  console.error(await res.text());
  process.exit(1);
}

const data = await res.json();

const fs = await import("node:fs/promises");
await fs.writeFile(
  "anniversary-bands-full.json",
  JSON.stringify(data, null, 2),
);
console.log(
  `Saved ${data.Products?.length ?? 0} products to anniversary-bands-full.json`,
);
