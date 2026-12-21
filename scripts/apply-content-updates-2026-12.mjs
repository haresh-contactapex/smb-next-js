// One-off content catch-up for a database that was not edited during the December 2026 storefront work
// (that work was done on the dev database). It brings another database, normally production, to the same
// state. It changes CONTENT only: no schema, no catalog or customer data.
//
//   1. Renames the Wedding Bands landing page /wedding-band -> /wedding-bands. A page already at
//      /wedding-bands (the old layout) is kept as a draft at /wedding-bands-old; footer text follows.
//   2. Home page content (home_page): Our Story button -> /about-shop-wedding-band, hero button -> /wedding-bands, the
//      Wedding Bands tile -> /all-products, Classic and Anniversary collection photos swapped, the Classic
//      Bands tile renamed "Classic Wedding Bands".
//   3. Puts src/cms-html/<slug>.html into the pages whose design changed: Wedding Bands, Anniversary Bands,
//      Classic Bands and the 11 city pages (like scripts/apply-cms-html.mjs: sanitised, previous version
//      saved to Version history).
//   4. Rewrites links in every CMS page and blog post: /wedding-band -> /wedding-bands and the stray
//      https://smb-next-js.vercel.app/... addresses -> relative links (previous version saved first).
//   5. Cushion diamond size chart: "Round MM Size" / "Round Carat Weight" -> "Cushion ...".
//
// It is safe to run twice (each step does nothing when already done) and it is a DRY RUN unless --apply
// is given: the dry run does all the work inside a transaction and rolls it back, so the counts are
// exact. All changes happen in ONE transaction, so a failure leaves the database untouched.
//
// It writes to whichever database DATABASE_URL points at (.env.local, or the variable already set in the
// shell), and prints the host and database name first. For production, set it in the shell:
//   PowerShell:  $env:DATABASE_URL = "postgresql://user:password@host:5432/dbname"
//   then:        node scripts/apply-content-updates-2026-12.mjs            (dry run)
//                node scripts/apply-content-updates-2026-12.mjs --apply    (make the changes)
// Back up the database first (pg_dump) if you can.
//
// Not done here, because they are not database content: the code and redirects are deployed from git, and
// sitemap.xml is uploaded by hand. Restart the app after deploying so next.config.js reloads its redirects.

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import pg from "pg";
import { runContentUpdates } from "./lib/content-updates-runner.mjs";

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
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");

const target = new URL(process.env.DATABASE_URL);
console.log(`Target database: ${target.hostname}${target.port ? `:${target.port}` : ""}${target.pathname}`);
console.log(apply ? "Mode: APPLY (changes will be committed)\n" : "Mode: dry run (everything is rolled back)\n");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await runContentUpdates(client, { apply });
} catch (error) {
  console.error("\nFailed, nothing was changed:", error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
