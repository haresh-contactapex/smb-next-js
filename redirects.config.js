/**
 * Permanent redirects to the one canonical address, https://www.shopweddingband.com.
 *
 *  - the old Shopify store (www.shopmyband.com, shopmyband.com), 218 old -> new URL pairs
 *    from "Redirection.xlsx" (30 Nov 2026);
 *  - the bare domain (shopweddingband.com) -> www;
 *  - plain http on the canonical host -> https.
 *
 * Only the paths differ for the 44 old CMS pages: /pages/<slug> became /<slug>.
 * Products (/products/<handle>), collections (/collections/<slug>) and blog
 * (/blogs/<category>[/<handle>]) keep the same path and only change host.
 *
 * Rules run before middleware and the App Router, so they apply to every request.
 * Every variant below sends the visitor to the final address in a single hop (no
 * http -> https -> www chain). Apache's .htaccess does the same one level earlier
 * (docs/deployment/cpanel-passenger-deployment.md §7); these rules are the fallback
 * for any request that still reaches the app on the wrong host or scheme.
 *
 * HTTPS is detected from X-Forwarded-Proto, which the reverse proxy sets. It is only
 * checked on the canonical host, so localhost and staging hosts are never redirected.
 */

const CANONICAL_HOST = "www.shopweddingband.com";
const BARE_HOST = "shopweddingband.com";
const OLD_HOSTS = ["www.shopmyband.com", "shopmyband.com"];
const ORIGIN = `https://${CANONICAL_HOST}`;

// Request shapes that must be sent to ORIGIN, each as the `has` conditions that select it.
const REDIRECTED_REQUESTS = [
  ...[...OLD_HOSTS, BARE_HOST].map((host) => [{ type: "host", value: host }]),
  [
    { type: "host", value: CANONICAL_HOST },
    { type: "header", key: "x-forwarded-proto", value: "http" },
  ],
];

// Pages whose address was changed to the URL slugs of the "Shop Wedding Band Meta Tags" sheet
// (Meta Data tab, URL Slugs column). The old address, and the old store's /pages/<old>, each
// go straight to the new one in a single hop.
const RENAMED_PAGES = {
  "ring-sizer-tool": "online-ring-sizer-tool",
  "los-angeles": "wedding-bands-los-angeles",
  "new-york": "wedding-bands-new-york",
  "atlanta": "wedding-bands-atlanta",
  "chicago": "wedding-bands-chicago",
  "texas": "wedding-bands-texas",
  "seattle": "wedding-bands-seattle",
  "san-francisco": "wedding-bands-san-francisco",
  "denver": "wedding-bands-denver",
  "austin": "wedding-bands-austin",
  "arizona": "wedding-bands-arizona",
  "portland": "wedding-bands-portland",
  "about-us": "about-shop-wedding-band",
  "contact": "contact-us",
  "appraisal": "wedding-band-appraisal",
  "returns-shipping": "returns-and-shipping-policy",
  "product-warranty": "wedding-band-warranty",
  "diamond-size-chart-cushion": "cushion-cut-diamond-size-chart",
  "diamond-size-chart-oval": "oval-cut-diamond-size-chart",
  "diamond-size-chart-emerald": "emerald-cut-diamond-size-chart",
  "diamond-size-chart-asscher": "asscher-cut-diamond-size-chart",
  "diamonds-education": "diamond-education",
  "diamond-shape": "diamond-shapes-guide",
  "diamonds-cut": "diamond-cut-guide",
  "diamond-certification": "diamond-certificate-guide",
  "gold": "gold-jewelry-guide",
  "silver": "silver-jewelry-guide",
  "platinum": "platinum-jewelry-guide",
  "jewelry": "jewelry-care-guide",
};
// Collection handles that were renamed the same way: /collections/<old> -> /collections/<new>.
const RENAMED_COLLECTIONS = {
  "new-arrivals": "new-arrival-wedding-bands",
};

// Shopify's "frontpage" collection was "all products": send it to the home page.
// Every other collection keeps its handle, which is also its category slug here.
function buildRedirects() {
  const rules = [];

  for (const has of REDIRECTED_REQUESTS) {
    // Renamed pages go straight to their new address (before the generic rules below).
    for (const [oldSlug, newSlug] of Object.entries(RENAMED_PAGES)) {
      rules.push({ source: `/pages/${oldSlug}`, has, destination: `${ORIGIN}/${newSlug}`, statusCode: 301 });
      rules.push({ source: `/${oldSlug}`, has, destination: `${ORIGIN}/${newSlug}`, statusCode: 301 });
    }
    for (const [oldHandle, newHandle] of Object.entries(RENAMED_COLLECTIONS)) {
      rules.push({ source: `/collections/${oldHandle}`, has, destination: `${ORIGIN}/collections/${newHandle}`, statusCode: 301 });
    }
    // Old CMS pages: /pages/<slug> -> /<slug>.
    rules.push({ source: "/pages/:slug", has, destination: `${ORIGIN}/:slug`, statusCode: 301 });
    rules.push({ source: "/collections/frontpage", has, destination: `${ORIGIN}/`, statusCode: 301 });
    // Everything else keeps its path (products, collections, blogs, home, ...).
    rules.push({ source: "/:path*", has, destination: `${ORIGIN}/:path*`, statusCode: 301 });
  }

  // Old links that reach the canonical host (or any other host serving this app) directly.
  for (const [oldSlug, newSlug] of Object.entries(RENAMED_PAGES)) {
    rules.push({ source: `/pages/${oldSlug}`, destination: `/${newSlug}`, statusCode: 301 });
    rules.push({ source: `/${oldSlug}`, destination: `/${newSlug}`, statusCode: 301 });
  }
  for (const [oldHandle, newHandle] of Object.entries(RENAMED_COLLECTIONS)) {
    rules.push({ source: `/collections/${oldHandle}`, destination: `/collections/${newHandle}`, statusCode: 301 });
  }
  rules.push({ source: "/pages/:slug", destination: "/:slug", statusCode: 301 });
  rules.push({ source: "/collections/frontpage", destination: "/", statusCode: 301 });
  // The Wedding Bands landing page moved from /wedding-band to /wedding-bands.
  rules.push({ source: "/wedding-band", destination: "/wedding-bands", statusCode: 301 });
  // The Classic Bands landing page moved from /classic-bands to /classic-wedding-bands.
  rules.push({ source: "/classic-bands", destination: "/classic-wedding-bands", statusCode: 301 });
  // The all-products listing used to live at /women-wedding-bands.
  rules.push({ source: "/women-wedding-bands", destination: "/all-products", statusCode: 301 });

  return rules;
}

module.exports = { buildRedirects, CANONICAL_HOST, BARE_HOST, OLD_HOSTS, RENAMED_PAGES, RENAMED_COLLECTIONS };
