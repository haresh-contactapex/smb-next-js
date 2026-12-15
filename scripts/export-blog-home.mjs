// Writes every blog post and the home page content of the database DATABASE_URL points at (normally your
// local one, from .env.local) to scripts/cms-content/blog-posts-export.json and home-page-export.json, so
// scripts/import-blog-home.mjs can copy them to another database. Who created or edited a post and the
// version history are not exported. Read-only: nothing in the database is changed.
//
// Usage:  node scripts/export-blog-home.mjs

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

// published_on is read as text (YYYY-MM-DD) so no time zone can shift the date.
const posts = await sql`
  SELECT slug, title, excerpt, content_html, featured_image_url, featured_image_alt, category_name, category_slug,
         author_name, tags, published_on::text AS published_on, seo_title, seo_description, status
  FROM blog_posts
  ORDER BY slug
`;
const [home] = await sql`SELECT content FROM home_page WHERE id = 1`;
if (!home) throw new Error("There is no home page row (home_page id 1) in this database.");

const dir = path.join(__dirname, "cms-content");
writeFileSync(path.join(dir, "blog-posts-export.json"), `${JSON.stringify(posts, null, 2)}\n`);
writeFileSync(path.join(dir, "home-page-export.json"), `${JSON.stringify(home.content, null, 2)}\n`);
console.log(`Exported ${posts.length} blog posts and the home page to scripts/cms-content/.`);
