// Pure helpers for scripts/apply-content-updates-2026-12.mjs (no database access, so they can be
// tested). Every transform is idempotent: running it on already-updated content changes nothing.

// The path of a link whether it is written "/x", "https://www.shopweddingband.com/x" or with a query.
export function pathOf(href) {
  if (typeof href !== "string") return "";
  const withoutOrigin = href.trim().replace(/^https?:\/\/[^/]+/i, "");
  return withoutOrigin.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
}

// The two Explore Our Collections photos that were swapped (Classic <-> Anniversary). Each entry is one
// way the data has been seen: uploaded files (the dev database) or the bundled storefront images (the
// code defaults). The swap is only done when both tiles still hold the "before" pair, so running it a
// second time (or on a database that was edited by hand) never swaps them back.
export const COLLECTION_IMAGE_PAIRS = [
  {
    classic: "/uploads/2026/11/02d5976f-ae6c-4db3-adeb-cdd82edd127e.jpg",
    anniversary: "/uploads/2026/11/9ac84d13-9a8a-4e27-b5a1-fa2d2a3a2b8d.jpg",
  },
  {
    classic: "/storefront/classic-bands/womens-classic-wedding-bands.jpg",
    anniversary: "/storefront/anniversary-bands/hero.jpg",
  },
];

// Home page content (the home_page.content JSON):
//  - Our Story button -> /about-shop-wedding-band (was the women's wedding bands listing)
//  - hero Shop Now button -> /wedding-bands
//  - the Wedding Bands collection tile -> /all-products (the listing moved from /women-wedding-bands)
//  - Classic and Anniversary collection photos swapped
// Returns { content, notes } where notes explain what changed or why something was left alone.
export function updateHomeContent(input) {
  const content = JSON.parse(JSON.stringify(input));
  const notes = [];

  if (content.story && typeof content.story.buttonHref === "string") {
    if (pathOf(content.story.buttonHref) === "/women-wedding-bands" || pathOf(content.story.buttonHref) === "/all-products") {
      if (content.story.buttonHref !== "/about-shop-wedding-band") {
        content.story.buttonHref = "/about-shop-wedding-band";
        notes.push("story.buttonHref -> /about-shop-wedding-band");
      }
    } else if (content.story.buttonHref !== "/about-shop-wedding-band") {
      notes.push(`story.buttonHref left as ${content.story.buttonHref} (not the old default)`);
    }
  }

  if (content.hero && typeof content.hero.buttonHref === "string") {
    const path = pathOf(content.hero.buttonHref);
    if (["/women-wedding-bands", "/all-products", "/wedding-band", "/wedding-bands"].includes(path)) {
      if (content.hero.buttonHref !== "/wedding-bands") {
        content.hero.buttonHref = "/wedding-bands";
        notes.push("hero.buttonHref -> /wedding-bands");
      }
    } else {
      notes.push(`hero.buttonHref left as ${content.hero.buttonHref} (not the old default)`);
    }
  }

  const tiles = Array.isArray(content.collections) ? content.collections : [];
  for (const tile of tiles) {
    if (typeof tile.href === "string" && pathOf(tile.href) === "/women-wedding-bands") {
      tile.href = "/all-products";
      notes.push(`collections "${tile.label}" href -> /all-products`);
    }
  }

  const classic = tiles.find((tile) => tile.label === "Classic Bands" || tile.label === "Classic Wedding Bands");
  const anniversary = tiles.find((tile) => tile.label === "Anniversary Bands");
  if (classic && anniversary) {
    const before = COLLECTION_IMAGE_PAIRS.find((pair) => classic.src === pair.classic && anniversary.src === pair.anniversary);
    const after = COLLECTION_IMAGE_PAIRS.find((pair) => classic.src === pair.anniversary && anniversary.src === pair.classic);
    if (before) {
      [classic.src, anniversary.src] = [anniversary.src, classic.src];
      notes.push("Classic and Anniversary collection photos swapped");
    } else if (!after) {
      notes.push("collection photos left alone: their paths are not the ones that were swapped (swap them in the admin if needed)");
    }
  }

  if (classic && classic.label === "Classic Bands") {
    classic.label = "Classic Wedding Bands";
    notes.push('collections "Classic Bands" renamed to "Classic Wedding Bands"');
  }

  return { content, notes };
}

const WEDDING_BAND_LINK = /(href=")((?:https?:\/\/[^"/]*)?)\/wedding-band(?=["?#/])/g;
const VERCEL_LINK = /(href=")https?:\/\/smb-next-js\.vercel\.app\/?/gi;

// Links inside a page or blog post body:
//  - /wedding-band -> /wedding-bands (the page was renamed)
//  - https://smb-next-js.vercel.app/x -> /x (a stray staging address)
export function rewriteLinks(html) {
  return html.replace(VERCEL_LINK, "$1/").replace(WEDDING_BAND_LINK, "$1$2/wedding-bands");
}

// The cushion size chart was copied from the round one.
export function cushionHeadings(html) {
  return html.replaceAll("Round MM Size", "Cushion MM Size").replaceAll("Round Carat Weight", "Cushion Carat Weight");
}
