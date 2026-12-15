// Writes every CMS page of the database DATABASE_URL points at (normally your local one, from .env.local)
// to scripts/cms-content/cms-pages-export.json, so scripts/import-cms-pages.mjs can copy them to another
// database. Only the page fields are exported (not who edited them, not the version history).
// Read-only: nothing in the database is changed.
//
// Usage:  node scripts/export-cms-pages.mjs

import { readFileSync, writeFileSync } from "fs";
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

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Add it to your .env.local file.");
const sql = pgTagged(process.env.DATABASE_URL);

const pages = await sql`
  SELECT slug, title, content_html, seo_title, seo_description, status, footer_group, footer_label, position
  FROM cms_pages
  ORDER BY slug
`;

const out = path.join(__dirname, "cms-content", "cms-pages-export.json");
writeFileSync(out, `${JSON.stringify(pages, null, 2)}\n`);
console.log(`Exported ${pages.length} CMS pages to ${path.relative(process.cwd(), out)}.`);
