// Applies the meta titles and descriptions of scripts/cms-content/seo-meta-2026-12.json (from the
// "Shop Wedding Band Meta Tags" sheet) to the database: CMS pages (cms_pages) by slug, and the
// /collections/<slug> pages (categories) by slug. Only seo_title and seo_description are changed;
// a path with no matching row is reported and skipped. It writes to whichever database DATABASE_URL
// points at (.env.local, or the variable set in the shell), so check which one that is.
// It is a dry run unless --apply is given.
//
// Usage:  node scripts/apply-seo-meta.mjs            dry run: lists what would change
//         node scripts/apply-seo-meta.mjs --apply    make the change

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { pgTagged } from "./lib/pg-tagged.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnvLocal() {
  let contents;
  try {
    contents = readFileSync(path.join(__dirname, "..", ".env.local"), "utf8");
  } catch {
    return;
  }
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (!match) continue;
    const [, key, rawValue = ""] = match;
    if (process.env[key] !== undefined) continue;
    process.env[key] = rawValue.replace(/^(['"])(.*)\1$/, "$2");
  }
}
loadEnvLocal();

const apply = process.argv.includes("--apply");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Add it to your .env.local file.");
const sql = pgTagged(process.env.DATABASE_URL);

const ENTRIES = JSON.parse(readFileSync(path.join(__dirname, "cms-content", "seo-meta-2026-12.json"), "utf8"));
const COLLECTION_PREFIX = "/collections/";

let changed = 0;
let same = 0;
const missing = [];
const tooLong = [];
const CATEGORY_SEO_DESCRIPTION_MAX = 180; // categories.seo_description is VARCHAR(255); the app limit is 180
for (const entry of ENTRIES) {
  const isCollection = entry.path.startsWith(COLLECTION_PREFIX);
  const slug = isCollection ? entry.path.slice(COLLECTION_PREFIX.length) : entry.path.replace(/^\//, "");
  const [row] = isCollection
    ? await sql`SELECT id, seo_title, seo_description FROM categories WHERE slug = ${slug}`
    : await sql`SELECT id, seo_title, seo_description FROM cms_pages WHERE slug = ${slug}`;
  if (!row) {
    missing.push(entry.path);
    continue;
  }
  if (isCollection && entry.seoDescription.length > CATEGORY_SEO_DESCRIPTION_MAX) {
    tooLong.push(`${entry.path} (${entry.seoDescription.length})`);
    continue;
  }
  if (row.seo_title === entry.seoTitle && row.seo_description === entry.seoDescription) {
    same += 1;
    continue;
  }
  changed += 1;
  console.log(`${apply ? "Updating" : "Would update"} ${entry.path}\n   title: ${row.seo_title || "(none)"}  ->  ${entry.seoTitle}`);
  if (!apply) continue;
  if (isCollection) {
    await sql`UPDATE categories SET seo_title = ${entry.seoTitle}, seo_description = ${entry.seoDescription} WHERE id = ${row.id}`;
  } else {
    await sql`UPDATE cms_pages SET seo_title = ${entry.seoTitle}, seo_description = ${entry.seoDescription}, updated_at = now() WHERE id = ${row.id}`;
  }
}
console.log(`\n${changed} ${apply ? "updated" : "to update"}, ${same} already up to date, ${missing.length} with no matching row.`);
if (missing.length) console.log("No row for: " + missing.join(", "));
if (tooLong.length) console.log(`Skipped, description over ${CATEGORY_SEO_DESCRIPTION_MAX} characters (category column limit): ${tooLong.join(", ")}`);
if (!apply) console.log("Dry run: nothing was written. Run again with --apply to make the change.");
await sql.end?.();
