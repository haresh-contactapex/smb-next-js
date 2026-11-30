/**
 * Permanent redirects from the old Shopify store (www.shopmyband.com) to the new site.
 * Source of truth: "Redirection.xlsx" (30 Nov 2026), 218 old -> new URL pairs.
 *
 * Only the paths differ for the 44 CMS pages: /pages/<slug> became /<slug>.
 * Products (/products/<handle>), collections (/collections/<slug>) and blog
 * (/blogs/<category>[/<handle>]) keep the same path and only change host.
 *
 * Rules run before middleware and the App Router, so they apply to every request.
 * Order matters: the host-specific rules come first so an old-host /pages/<slug> URL
 * reaches its final address in a single hop.
 */

const NEW_HOST = "shopweddingband.com";
const OLD_HOSTS = ["www.shopmyband.com", "shopmyband.com"];

// Shopify's "frontpage" collection was "all products": send it to the home page.
// Every other collection keeps its handle, which is also its category slug here.
function buildRedirects() {
  const rules = [];
  const frontpage = (host) => ({
    source: "/collections/frontpage",
    ...(host && { has: [{ type: "host", value: host }] }),
    destination: host ? `https://${NEW_HOST}/` : "/",
    statusCode: 301,
  });

  for (const host of OLD_HOSTS) {
    const has = [{ type: "host", value: host }];
    // Old CMS pages: /pages/<slug> -> /<slug> on the new host.
    rules.push({
      source: "/pages/:slug",
      has,
      destination: `https://${NEW_HOST}/:slug`,
      statusCode: 301,
    });
    rules.push(frontpage(host));
    // Everything else keeps its path (products, collections, blogs, home, ...).
    rules.push({
      source: "/:path*",
      has,
      destination: `https://${NEW_HOST}/:path*`,
      statusCode: 301,
    });
  }

  // Old links that reach the new host (or any other host serving this app) directly.
  rules.push({ source: "/pages/:slug", destination: "/:slug", statusCode: 301 });

  rules.push(frontpage(null));

  return rules;
}

module.exports = { buildRedirects, NEW_HOST, OLD_HOSTS };
