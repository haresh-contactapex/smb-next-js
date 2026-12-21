// Renames CMS page slugs, the New Arrivals collection handle, and the footer text row that is keyed
// by that collection's address, to the URL slugs of the "Shop Wedding Band Meta Tags" sheet
// (Meta Data tab, URL Slugs column). The old addresses keep working: redirects.config.js sends each
// old address to the new one with a 301.
//
// It writes to whichever database DATABASE_URL points at (.env.local, or the variable set in the
// shell), so check which one that is, and take a backup first. A rename is skipped when the old row
// is missing (already renamed) or the new slug is already taken. It is a dry run unless --apply is
// given.
//
// Usage:  node scripts/rename-page-slugs-2026-12.mjs            dry run: lists what would change
//         node scripts/rename-page-slugs-2026-12.mjs --apply    make the change

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import path from "path";
import { pgTagged } from "./lib/pg-tagged.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { RENAMED_PAGES, RENAMED_COLLECTIONS } = createRequire(import.meta.url)("../redirects.config.js");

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

let renamed = 0;
let skipped = 0;
const verb = apply ? "Renaming" : "Would rename";

for (const [oldSlug, newSlug] of Object.entries(RENAMED_PAGES)) {
  const [row] = await sql`SELECT id FROM cms_pages WHERE slug = ${oldSlug}`;
  const [taken] = await sql`SELECT id FROM cms_pages WHERE slug = ${newSlug}`;
  if (!row || taken) {
    skipped += 1;
    console.log(`Skipped page /${oldSlug}: ${taken ? `/${newSlug} already exists` : "no such page (already renamed?)"}`);
    continue;
  }
  console.log(`${verb} page /${oldSlug} -> /${newSlug}`);
  renamed += 1;
  if (apply) await sql`UPDATE cms_pages SET slug = ${newSlug}, updated_at = now() WHERE id = ${row.id}`;
}

for (const [oldHandle, newHandle] of Object.entries(RENAMED_COLLECTIONS)) {
  const [row] = await sql`SELECT id FROM categories WHERE slug = ${oldHandle}`;
  const [taken] = await sql`SELECT id FROM categories WHERE slug = ${newHandle}`;
  if (!row || taken) {
    skipped += 1;
    console.log(`Skipped collection /collections/${oldHandle}: ${taken ? "new handle already exists" : "no such category (already renamed?)"}`);
  } else {
    console.log(`${verb} collection /collections/${oldHandle} -> /collections/${newHandle}`);
    renamed += 1;
    if (apply) await sql`UPDATE categories SET slug = ${newHandle} WHERE id = ${row.id}`;
  }
  // The footer text for that collection page is keyed by its address.
  const oldPath = `/collections/${oldHandle}`;
  const newPath = `/collections/${newHandle}`;
  const [footer] = await sql`SELECT id FROM footer_texts WHERE path = ${oldPath}`;
  const [footerTaken] = await sql`SELECT id FROM footer_texts WHERE path = ${newPath}`;
  if (footer && !footerTaken) {
    console.log(`${verb} footer text ${oldPath} -> ${newPath}`);
    if (apply) await sql`UPDATE footer_texts SET path = ${newPath}, updated_at = now() WHERE id = ${footer.id}`;
  }
}

console.log(`\n${renamed} ${apply ? "renamed" : "to rename"}, ${skipped} skipped.`);
if (!apply) console.log("Dry run: nothing was written. Run again with --apply to make the change.");
await sql.end?.();
