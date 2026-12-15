// Copies the blog posts and home page content exported by scripts/export-blog-home.mjs into the database
// DATABASE_URL points at. Blog posts are matched by slug: an existing post is overwritten with the exported
// fields (its previous title and content are saved to blog_post_revisions first), a missing one is created,
// and posts that are not in the file are left alone. The home page row is replaced with the exported content
// (it has no version history, so take a backup first). Who created or edited something is not touched.
// It is a dry run unless --apply is given.
//
// Usage:  node scripts/import-blog-home.mjs            dry run: lists what would change
//         node scripts/import-blog-home.mjs --apply    make the change

import { readFileSync } from "fs";
import { isDeepStrictEqual } from "util";
import { fileURLToPath } from "url";
import path from "path";
import { pgTagged } from "./lib/pg-tagged.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_REVISIONS = 20; // keep in step with src/lib/blog.js
const FIELDS = [
  "title", "excerpt", "content_html", "featured_image_url", "featured_image_alt", "category_name", "category_slug",
  "author_name", "tags", "published_on", "seo_title", "seo_description", "status",
];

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

const readJson = (name) => JSON.parse(readFileSync(path.join(__dirname, "cms-content", name), "utf8"));
const posts = readJson("blog-posts-export.json");
const homeContent = readJson("home-page-export.json");
if (!Array.isArray(posts) || !posts.length) throw new Error("blog-posts-export.json has no posts.");

// ---- Blog posts ----
let created = 0;
let updated = 0;
let same = 0;

for (const post of posts) {
  const [current] = await sql`
    SELECT id, title, excerpt, content_html, featured_image_url, featured_image_alt, category_name, category_slug,
           author_name, tags, published_on::text AS published_on, seo_title, seo_description, status
    FROM blog_posts WHERE slug = ${post.slug}
  `;

  if (!current) {
    created += 1;
    console.log(`Would create /blogs/.../${post.slug} (${post.status})`);
    if (apply) {
      await sql`
        INSERT INTO blog_posts (slug, title, excerpt, content_html, featured_image_url, featured_image_alt, category_name,
                                category_slug, author_name, tags, published_on, seo_title, seo_description, status)
        VALUES (${post.slug}, ${post.title}, ${post.excerpt}, ${post.content_html}, ${post.featured_image_url},
                ${post.featured_image_alt}, ${post.category_name}, ${post.category_slug}, ${post.author_name}, ${post.tags},
                ${post.published_on}::date, ${post.seo_title}, ${post.seo_description}, ${post.status})
      `;
    }
    continue;
  }

  const changed = FIELDS.filter((field) => !isDeepStrictEqual(current[field] ?? null, post[field] ?? null));
  if (!changed.length) {
    same += 1;
    continue;
  }
  updated += 1;
  console.log(`Would update ${post.slug}: ${changed.join(", ")}`);
  if (!apply) continue;

  if (changed.includes("content_html") || changed.includes("title")) {
    await sql`
      INSERT INTO blog_post_revisions (post_id, title, content_html, edited_by)
      VALUES (${current.id}, ${current.title}, ${current.content_html}, NULL)
    `;
  }
  await sql`
    UPDATE blog_posts SET
      title = ${post.title}, excerpt = ${post.excerpt}, content_html = ${post.content_html},
      featured_image_url = ${post.featured_image_url}, featured_image_alt = ${post.featured_image_alt},
      category_name = ${post.category_name}, category_slug = ${post.category_slug}, author_name = ${post.author_name},
      tags = ${post.tags}, published_on = ${post.published_on}::date, seo_title = ${post.seo_title},
      seo_description = ${post.seo_description}, status = ${post.status}, updated_at = now()
    WHERE id = ${current.id}
  `;
  await sql`
    DELETE FROM blog_post_revisions
    WHERE post_id = ${current.id}
      AND id NOT IN (SELECT id FROM blog_post_revisions WHERE post_id = ${current.id} ORDER BY created_at DESC LIMIT ${MAX_REVISIONS})
  `;
}

console.log(`\nBlog posts: ${created} to create, ${updated} to update, ${same} already identical.`);

// ---- Home page ----
const [home] = await sql`SELECT content FROM home_page WHERE id = 1`;
if (!home) {
  console.log("Home page: no row yet, would create it.");
  if (apply) await sql`INSERT INTO home_page (id, content) VALUES (1, ${JSON.stringify(homeContent)}::jsonb)`;
} else if (isDeepStrictEqual(home.content, homeContent)) {
  console.log("Home page: already identical.");
} else {
  const keys = [...new Set([...Object.keys(home.content || {}), ...Object.keys(homeContent)])]
    .filter((key) => !isDeepStrictEqual(home.content?.[key], homeContent[key]));
  console.log(`Home page: would update (sections that differ: ${keys.join(", ") || "n/a"}).`);
  if (apply) await sql`UPDATE home_page SET content = ${JSON.stringify(homeContent)}::jsonb, updated_at = now() WHERE id = 1`;
}

console.log(apply ? "\nApplied." : "\nDry run: nothing was written. Run again with --apply to make the change.");
