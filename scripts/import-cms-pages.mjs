// Copies the CMS pages in scripts/cms-content/cms-pages-export.json (made by scripts/export-cms-pages.mjs)
// into the database DATABASE_URL points at, matching pages by slug. A page that already exists is overwritten
// with the exported title, content, SEO fields, status, footer placement and position; its previous content is
// saved to cms_page_revisions first, so Version history in the admin can bring it back. A page that does not
// exist is created. Pages in the database that are not in the file are left alone. Who created or edited a page
// is not touched.
// It is a dry run unless --apply is given.
//
// Usage:  node scripts/import-cms-pages.mjs            dry run: lists what would change
//         node scripts/import-cms-pages.mjs --apply    make the change

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { pgTagged } from "./lib/pg-tagged.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_REVISIONS = 20; // keep in step with src/lib/cms.js
const FIELDS = ["title", "content_html", "seo_title", "seo_description", "status", "footer_group", "footer_label", "position"];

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
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
const sql = pgTagged(process.env.DATABASE_URL);

const pages = JSON.parse(readFileSync(path.join(__dirname, "cms-content", "cms-pages-export.json"), "utf8"));
if (!Array.isArray(pages) || !pages.length) throw new Error("cms-pages-export.json has no pages.");

let created = 0;
let updated = 0;
let same = 0;

for (const page of pages) {
  const [current] = await sql`
    SELECT id, title, content_html, seo_title, seo_description, status, footer_group, footer_label, position
    FROM cms_pages WHERE slug = ${page.slug}
  `;

  if (!current) {
    created += 1;
    console.log(`Would create /${page.slug} (${page.status})`);
    if (apply) {
      await sql`
        INSERT INTO cms_pages (slug, title, content_html, seo_title, seo_description, status, footer_group, footer_label, position)
        VALUES (${page.slug}, ${page.title}, ${page.content_html}, ${page.seo_title}, ${page.seo_description},
                ${page.status}, ${page.footer_group}, ${page.footer_label}, ${page.position})
      `;
    }
    continue;
  }

  const changed = FIELDS.filter((field) => (current[field] ?? null) !== (page[field] ?? null));
  if (!changed.length) {
    same += 1;
    continue;
  }
  updated += 1;
  console.log(`Would update /${page.slug}: ${changed.join(", ")}`);
  if (!apply) continue;

  if (changed.includes("content_html") || changed.includes("title")) {
    await sql`
      INSERT INTO cms_page_revisions (page_id, title, content_html, edited_by)
      VALUES (${current.id}, ${current.title}, ${current.content_html}, NULL)
    `;
  }
  await sql`
    UPDATE cms_pages SET
      title = ${page.title}, content_html = ${page.content_html}, seo_title = ${page.seo_title},
      seo_description = ${page.seo_description}, status = ${page.status}, footer_group = ${page.footer_group},
      footer_label = ${page.footer_label}, position = ${page.position}, updated_at = now()
    WHERE id = ${current.id}
  `;
  await sql`
    DELETE FROM cms_page_revisions
    WHERE page_id = ${current.id}
      AND id NOT IN (SELECT id FROM cms_page_revisions WHERE page_id = ${current.id} ORDER BY created_at DESC LIMIT ${MAX_REVISIONS})
  `;
}

console.log(`\n${created} to create, ${updated} to update, ${same} already identical.`);
console.log(apply ? "Applied. Earlier versions are in each page's Version history." : "Dry run: nothing was written. Run again with --apply to make the change.");
