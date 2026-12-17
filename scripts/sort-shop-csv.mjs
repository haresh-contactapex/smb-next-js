// Sorts the variants of a shop-format product CSV (an admin export or the nightly products.csv): metals as the
// shop lists them (14K White, Yellow, Rose, 18K White, Yellow, Rose, Platinum), band sizes 5 to 10. Nothing else
// changes, and nothing is written to the database.
//
//   node scripts/sort-shop-csv.mjs <in.csv> <out.csv>

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sortVariantRows } from "./stuller-overlay.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const Papa = createRequire(path.join(here, "..", "package.json"))("papaparse");

const [inFile, outFile] = process.argv.slice(2);
if (!inFile || !outFile) {
  console.error("Usage: node scripts/sort-shop-csv.mjs <in.csv> <out.csv>");
  process.exit(1);
}

const parsed = Papa.parse(readFileSync(inFile, "utf8").replace(/^﻿/, ""), { header: true, skipEmptyLines: true });
const header = parsed.meta.fields;
const rows = sortVariantRows(parsed.data);
const csv = Papa.unparse({ fields: header, data: rows.map((r) => header.map((h) => r[h] ?? "")) }, { newline: "\n" });
writeFileSync(outFile, csv, "utf8"); // no BOM, LF line ends: the same as the admin export
console.log("Wrote " + rows.length + " rows to " + outFile);
