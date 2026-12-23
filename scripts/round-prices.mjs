// One-off backfill: rounds every product and variant price (and compare-at price) already in the
// database UP to the store's x5.99 / x9.99 rule (src/lib/shared/priceRounding.js). New and imported
// prices are rounded as they are saved; this fixes the rows that were saved before the rule existed.
//
//   node --no-warnings scripts/round-prices.mjs           dry run: lists what would change, writes nothing
//   node --no-warnings scripts/round-prices.mjs --apply   writes the changes in one transaction
//
// Uses DATABASE_URL (from the environment, else .env.local). It refuses a database that is not on
// localhost unless --allow-remote is given, so a local run can never touch the live shop by accident.
// Placed orders keep the prices they were bought at: order tables are not touched.

import { existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apply = process.argv.includes("--apply");
const allowRemote = process.argv.includes("--allow-remote");

const envFile = path.join(root, ".env.local");
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (and .env.local has none).");

const host = new URL(process.env.DATABASE_URL).hostname;
if (!allowRemote && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  throw new Error(`Refusing to run against ${host}: not localhost. Pass --allow-remote only if you mean it.`);
}

const { roundUpToValidPrice, roundUpToValidPriceOrNull } = await import(
  pathToFileURL(path.join(root, "src", "lib", "shared", "priceRounding.js")).href
);
const { Client } = createRequire(path.join(root, "package.json"))("pg");

const same = (a, b) => (a === null || b === null ? a === b : Math.abs(Number(a) - Number(b)) < 0.005);

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  await client.query("BEGIN");

  const tables = [
    { table: "products", label: "product", name: "title" },
    { table: "product_variants", label: "variant", name: "sku" },
  ];
  const report = [];
  let changedRows = 0;
  let totalRows = 0;

  for (const { table, label, name } of tables) {
    const { rows } = await client.query(`SELECT id, ${name} AS name, price, compare_at_price FROM ${table}`);
    totalRows += rows.length;
    for (const row of rows) {
      const price = row.price === null ? null : roundUpToValidPrice(row.price);
      const compare = roundUpToValidPriceOrNull(row.compare_at_price);
      // A product price of 0 (draft with no price) and a variant with no price of its own stay as they are.
      const nextPrice = row.price === null || Number(row.price) <= 0 ? row.price : price;
      if (same(row.price, nextPrice) && same(row.compare_at_price, compare)) continue;

      changedRows += 1;
      if (report.length < 15) {
        report.push(`${label} ${row.name ?? row.id}: ${row.price} -> ${nextPrice}` +
          (same(row.compare_at_price, compare) ? "" : `, compare-at ${row.compare_at_price} -> ${compare}`));
      }
      if (apply) {
        await client.query(`UPDATE ${table} SET price = $2, compare_at_price = $3, updated_at = now() WHERE id = $1`, [
          row.id,
          nextPrice,
          compare,
        ]);
      }
    }
  }

  console.log(`${apply ? "Updated" : "Would update"} ${changedRows} of ${totalRows} rows on ${host}.`);
  for (const line of report) console.log(`  ${line}`);
  if (changedRows > report.length) console.log(`  ... and ${changedRows - report.length} more`);

  await client.query(apply ? "COMMIT" : "ROLLBACK");
  if (!apply) console.log("Dry run: nothing written. Run again with --apply to write.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
