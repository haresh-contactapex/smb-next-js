// The work of scripts/apply-content-updates-2026-12.mjs as a function of a connected pg client, so it can
// be rehearsed (on temporary tables) as well as run. Read that script's header for what it does.
import { readFileSync, existsSync } from "fs";
import { fileURLToPath, pathToFileURL } from "url";
import path from "path";
import { updateHomeContent, rewriteLinks, cushionHeadings } from "./content-updates-2026-12.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAX_REVISIONS = 20; // keep in step with src/lib/cms.js and src/lib/blog.js

// CMS pages whose body comes from src/cms-html/<file>.html. The Wedding Bands page is written to the
// slug "wedding-bands", which is only safe once the rename in step 1 has happened (guarded below).
const CITIES = ["arizona", "atlanta", "austin", "chicago", "denver", "los-angeles", "new-york", "portland", "san-francisco", "seattle", "texas"];
const HTML_PAGES = [
  { slug: "wedding-bands", file: "wedding-bands.html", needsLandingMarker: true },
  { slug: "anniversary-bands", file: "anniversary-bands.html" },
  { slug: "classic-wedding-bands", file: "classic-wedding-bands.html" },
  ...CITIES.map((slug) => ({ slug, file: `${slug}.html` })),
];

// Runs every step in one transaction. With apply it commits; otherwise it rolls back (a dry run whose
// counts are exact). Returns the list of messages it printed.
export async function runContentUpdates(client, { apply = false, log = console.log } = {}) {
  const { sanitizeCmsHtml } = await import(pathToFileURL(path.join(ROOT, "src", "lib", "sanitizeHtml.js")).href);

  const q = async (text, params) => (await client.query(text, params)).rows;
  const one = async (text, params) => (await q(text, params))[0] || null;
  const tableExists = async (name) => Boolean((await one("SELECT to_regclass($1) AS t", [name]))?.t);

  const summary = [];
  const note = (message) => {
    summary.push(message);
    log(`  ${message}`);
  };

  async function saveCmsRevision(page) {
    await q("INSERT INTO cms_page_revisions (page_id, title, content_html, edited_by) VALUES ($1, $2, $3, NULL)", [page.id, page.title, page.content_html]);
    await q(
      `DELETE FROM cms_page_revisions WHERE page_id = $1
         AND id NOT IN (SELECT id FROM cms_page_revisions WHERE page_id = $1 ORDER BY created_at DESC LIMIT $2)`,
      [page.id, MAX_REVISIONS],
    );
  }

  async function saveBlogRevision(post) {
    await q("INSERT INTO blog_post_revisions (post_id, title, content_html, edited_by) VALUES ($1, $2, $3, NULL)", [post.id, post.title, post.content_html]);
    await q(
      `DELETE FROM blog_post_revisions WHERE post_id = $1
         AND id NOT IN (SELECT id FROM blog_post_revisions WHERE post_id = $1 ORDER BY created_at DESC LIMIT $2)`,
      [post.id, MAX_REVISIONS],
    );
  }

  try {
    await client.query("BEGIN");

    const hasCms = await tableExists("cms_pages");
    const hasBlog = await tableExists("blog_posts");
    const hasHome = await tableExists("home_page");
    const hasFooter = await tableExists("footer_texts");
    let renamedThisRun = false;

    // 1. Rename the Wedding Bands page.
    log("1. Wedding Bands page slug");
    if (!hasCms) {
      note("cms_pages table is missing: skipped");
    } else {
      const current = await one("SELECT id, slug FROM cms_pages WHERE slug = 'wedding-band'");
      if (!current) {
        note("no page at /wedding-band: nothing to rename (already done?)");
      } else {
        const occupied = await one("SELECT id FROM cms_pages WHERE slug = 'wedding-bands'");
        const parked = await one("SELECT id FROM cms_pages WHERE slug = 'wedding-bands-old'");
        if (occupied && parked) {
          note("SKIPPED: both /wedding-bands and /wedding-bands-old already exist; resolve by hand in the admin");
        } else {
          if (occupied) {
            await q("UPDATE cms_pages SET slug = 'wedding-bands-old', title = 'Wedding Band (old layout)', status = 'draft', updated_at = now() WHERE id = $1", [occupied.id]);
            note("old /wedding-bands page moved to a draft at /wedding-bands-old");
          }
          await q("UPDATE cms_pages SET slug = 'wedding-bands', updated_at = now() WHERE id = $1", [current.id]);
          note("/wedding-band renamed to /wedding-bands");
          renamedThisRun = true;
        }
      }
    }
    if (hasFooter) {
      const footer = await one("SELECT path FROM footer_texts WHERE path = '/wedding-band'");
      const clash = await one("SELECT path FROM footer_texts WHERE path = '/wedding-bands'");
      if (footer && !clash) {
        await q("UPDATE footer_texts SET path = '/wedding-bands' WHERE path = '/wedding-band'");
        note("footer text path /wedding-band -> /wedding-bands");
      } else if (footer && clash) {
        note("SKIPPED footer text: both /wedding-band and /wedding-bands have footer text; merge by hand");
      }
    }

    // 1b. Rename the Classic Bands page /classic-bands -> /classic-wedding-bands (the 301 is in redirects.config.js).
    log("1b. Classic Bands page slug");
    if (hasCms) {
      const classic = await one("SELECT id FROM cms_pages WHERE slug = 'classic-bands'");
      const classicTaken = await one("SELECT id FROM cms_pages WHERE slug = 'classic-wedding-bands'");
      if (!classic) {
        note("no page at /classic-bands: nothing to rename (already done?)");
      } else if (classicTaken) {
        note("SKIPPED: /classic-wedding-bands already exists; resolve by hand in the admin");
      } else {
        await q("UPDATE cms_pages SET slug = 'classic-wedding-bands', updated_at = now() WHERE id = $1", [classic.id]);
        note("/classic-bands renamed to /classic-wedding-bands");
      }
    }
    if (hasFooter) {
      const footer = await one("SELECT path FROM footer_texts WHERE path = '/classic-bands'");
      const clash = await one("SELECT path FROM footer_texts WHERE path = '/classic-wedding-bands'");
      if (footer && !clash) {
        await q("UPDATE footer_texts SET path = '/classic-wedding-bands' WHERE path = '/classic-bands'");
        note("footer text path /classic-bands -> /classic-wedding-bands");
      } else if (footer && clash) {
        note("SKIPPED footer text: both /classic-bands and /classic-wedding-bands have footer text; merge by hand");
      }
    }

    // 2. Home page content.
    log("2. Home page content");
    if (!hasHome) {
      note("home_page table is missing: skipped");
    } else {
      const row = await one("SELECT content FROM home_page WHERE id = 1");
      if (!row) {
        note("no saved home page content (the site shows the code defaults, which already have these changes)");
      } else {
        const { content, notes } = updateHomeContent(row.content);
        if (!notes.length) note("already up to date");
        for (const line of notes) note(line);
        if (JSON.stringify(content) !== JSON.stringify(row.content)) {
          await q("UPDATE home_page SET content = $1::jsonb, updated_at = now() WHERE id = 1", [JSON.stringify(content)]);
        }
      }
    }

    // 3. Page bodies from src/cms-html.
    log("3. Page bodies from src/cms-html");
    if (hasCms) {
      for (const entry of HTML_PAGES) {
        const file = path.join(ROOT, "src", "cms-html", entry.file);
        if (!existsSync(file)) {
          note(`/${entry.slug}: ${entry.file} not found: skipped`);
          continue;
        }
        const page = await one("SELECT id, slug, title, content_html FROM cms_pages WHERE slug = $1", [entry.slug]);
        if (!page) {
          note(`/${entry.slug}: page does not exist: skipped`);
          continue;
        }
        if (entry.needsLandingMarker && !renamedThisRun && !page.content_html.includes("smb-landing")) {
          note(`/${entry.slug}: SKIPPED, it still has the old layout (the rename in step 1 did not happen)`);
          continue;
        }
        const html = sanitizeCmsHtml(readFileSync(file, "utf8")).trim();
        if (!html) {
          note(`/${entry.slug}: ${entry.file} is empty after cleaning: skipped`);
          continue;
        }
        if (page.content_html === html) {
          note(`/${entry.slug}: already up to date`);
          continue;
        }
        await saveCmsRevision(page);
        await q("UPDATE cms_pages SET content_html = $1, updated_at = now() WHERE id = $2", [html, page.id]);
        note(`/${entry.slug}: updated (${page.content_html.length} -> ${html.length} characters)`);
      }
    }

    // 4. Link rewrites in CMS pages and blog posts.
    log("4. Links inside pages and blog posts");
    for (const [table, exists, saveRevision, label] of [
      ["cms_pages", hasCms, saveCmsRevision, "page"],
      ["blog_posts", hasBlog, saveBlogRevision, "blog post"],
    ]) {
      if (!exists) {
        note(`${table} table is missing: skipped`);
        continue;
      }
      const rows = await q(`SELECT id, slug, title, content_html FROM ${table} WHERE content_html ~ 'href="[^"]*(/wedding-band["?#/]|vercel\\.app)'`);
      let changed = 0;
      for (const row of rows) {
        const next = rewriteLinks(row.content_html);
        if (next === row.content_html) continue;
        await saveRevision(row);
        await q(`UPDATE ${table} SET content_html = $1, updated_at = now() WHERE id = $2`, [next, row.id]);
        changed += 1;
      }
      note(`${changed} ${label}${changed === 1 ? "" : "s"} had links rewritten`);
    }

    // 5. Cushion size chart headings.
    log("5. Cushion diamond size chart");
    if (hasCms) {
      const chart = await one("SELECT id, slug, title, content_html FROM cms_pages WHERE slug = 'diamond-size-chart-cushion'");
      if (!chart) {
        note("no /diamond-size-chart-cushion page: skipped");
      } else {
        const next = cushionHeadings(chart.content_html);
        if (next === chart.content_html) {
          note("already up to date");
        } else {
          await saveCmsRevision(chart);
          await q("UPDATE cms_pages SET content_html = $1, updated_at = now() WHERE id = $2", [next, chart.id]);
          note("table headings now say Cushion");
        }
      }
    }

    if (apply) {
      await client.query("COMMIT");
      log("\nDone: changes committed.");
    } else {
      await client.query("ROLLBACK");
      log("\nDry run: nothing was written. Run again with --apply to make these changes.");
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
  return summary;
}
