// Fills Stuller prices and photo galleries into shop-format product rows. Shared by
// stuller-to-shop-csv.mjs (command line, works on an exported CSV) and stuller-sync-shop-csv.mjs (the
// nightly job, works on rows read from the shop database). Pure: no file, network or database access.
//
// rows            shop rows as objects keyed by column name (handle, price, option1_value, variant_price, ...)
// entries         Map of shop handle -> { category, baseSku, colors? } (see stuller-map.json)
// getStullerRows  (category) => rows of that category's Stuller file (columns BaseSku, Metal, Price, SizePrices,
//                 ImageUrls)
//
// For each variant of a mapped product whose Color (the metal) exists at Stuller:
//   variant_price        = Stuller price of that band size x 1.5, 2 decimals. Stuller prices a ring by size (sizing
//                          charge), so the SizePrices column ("5=815.99|6=846.99|...", written by stuller_variants.php)
//                          gives each size its own price; a size missing there uses the file's plain Price
//   variant_image_url    = first Stuller photo of that metal
//   variant_gallery_urls = all Stuller photos of that metal, ";"-separated
// Stuller prices band sizes 6 to 8 only: size 5 takes the size 6 price, 5.5 the 6.5 price, and sizes above 8 the size 8
// price + $75 per half size past 8 (8.5 +75, 9 +150, 9.5 +225, 10 +300).
// 18K White/Yellow/Rose = the same color's 14K shop price of the same band size + $450, with the Stuller 18K photos when there are
// any, else that color's 14K photos. Platinum = the 14K White Gold shop price of the same band size + $650
// (Stuller's platinum price is not used), with Stuller's platinum photos when there are any. The product-level
// price becomes the lowest variant price.
// Classic and contemporary bands (EXACT_SIZE_CATEGORIES) are different: Stuller sells each band size as its own SKU with its own price, so
// every size takes its own Stuller price (SizePrices, written by stuller-size-prices.mjs) x 1.5, with no borrowing from
// another size and no oversize extra. A size Stuller does not sell keeps the price it has in the shop and is reported (contemporary bands: size 5 takes the size 5.5 price, size 7 the size 7.5 price, and any other size Stuller does not sell takes the nearest size it does sell, a tie going to the larger one).
// "colors" in an entry maps a shop Color value to a Stuller Metal where the names differ. "extra" ([{ metal, sku }]) adds
// another Stuller SKU for a shop Color that has no row under the entry baseSku (the file must hold a row for that SKU).
// Stuller's API has no discounted-price field (Price is the list price, DiscountPercent the deal percentage), so a size on a
// deal is priced with its discount taken off (SizePrices, written with stuller-size-prices.mjs --deals) and its list price is
// kept in SizeListPrices. For classic and contemporary bands a size whose list price is above the price used gets
// variant_compare_at_price = list price x 1.5 (+ the same 18K / platinum extra), so the shop shows the old price struck out;
// every other size of those categories gets it emptied, so an ended deal leaves no stale "was" price behind.
// Every mapped category also takes its product title from Stuller (see stullerTitle).
// The product's own photos (image_url, the first one is what the listing shows) become Stuller's photos of the first
// metal that has any, followed by the shop's own uploads, which are always kept (see productPhotos).
// Everything else is left as it is, and so is any metal Stuller lacks. options.keepPrices = photos only.

const EIGHTEEN_K_EXTRA = 450;
const PLATINUM_EXTRA = 650;
// Stuller prices band sizes 6 to 8 only. Every half size above 8 adds this much more to the same metal's size 8 price
// (8.5 = +75, 9 = +150, 9.5 = +225, 10 = +300). 18K and platinum inherit it from the 14K price.
const OVERSIZE_FROM = 8;
const OVERSIZE_STEP_PRICE = 75;
// Categories whose Stuller bands have one SKU (and one price) per band size.
export const EXACT_SIZE_CATEGORIES = new Set(["womens-classic-band", "contemporary-metal-bands"]);
// Of those, the categories where a band size Stuller does not price takes a neighbouring size price instead:
// size 5 takes the size 5.5 price, size 7 the size 7.5 price.
const NEIGHBOUR_SIZE = { "contemporary-metal-bands": { 5: "5.5", 7: "7.5" } };
// Of those, the categories where a band size Stuller does not price (and that has no neighbour above, or whose neighbour is
// not sold either) takes the price of the nearest band size Stuller does sell; two equally near sizes take the larger one.
const NEAREST_SIZE_CATEGORIES = new Set(["contemporary-metal-bands"]);
const norm = (s) => String(s || "").trim().toLowerCase();

// Shop price of a 14K metal: Stuller's price x 1.5. 18K and platinum are priced from the 14K price of the same size.
export function shopPrice(stullerPrice, metal) {
  let price = Number(stullerPrice) * 1.5;
  if (/18K/i.test(metal)) price += EIGHTEEN_K_EXTRA;
  return Math.round(price * 100) / 100;
}

// Stuller has no price for sizes 5 and 5.5 or above 8, so the shop borrows one: size 5 takes Stuller's size 6 price and
// size 5.5 its size 6.5 price; sizes above 8 take Stuller's size 8 price (plus oversizeExtra below).
export function stullerSize(size) {
  const n = parseFloat(size);
  if (!Number.isFinite(n)) return size;
  if (n < 6) return String(n + 1);
  if (n > OVERSIZE_FROM) return String(OVERSIZE_FROM);
  return size;
}

// The extra charge of a band size above 8: $75 for each half size past 8 (8.5 +75, 9 +150, 9.5 +225, 10 +300).
export function oversizeExtra(size) {
  const n = parseFloat(size);
  if (!Number.isFinite(n) || n <= OVERSIZE_FROM) return 0;
  return Math.round((n - OVERSIZE_FROM) / 0.5) * OVERSIZE_STEP_PRICE;
}

// Stuller's price of one metal at one band size: the size's entry in the SizePrices column ("5=815.99|6=846.99"),
// else the row's plain Price (Stuller's price at ring size 7).
export function stullerPriceAt(stullerRow, size) {
  const want = parseFloat(size);
  for (const part of String(stullerRow.SizePrices || "").split("|")) {
    const [key, value] = part.split("=");
    if (Number.isFinite(want) && parseFloat(key) === want && Number(value) > 0) return Number(value);
  }
  return Number(stullerRow.Price);
}

// Stuller's price of one metal at exactly one band size (classic bands), or null when Stuller has no such size.
export function stullerExactPriceAt(stullerRow, size) {
  const want = parseFloat(size);
  for (const part of String(stullerRow.SizePrices || "").split("|")) {
    const [key, value] = part.split("=");
    if (Number.isFinite(want) && parseFloat(key) === want && Number(value) > 0) return Number(value);
  }
  return null;
}

// Stuller's LIST price of one metal at exactly one band size (the SizeListPrices column), or null when the file has none.
export function stullerExactListPriceAt(stullerRow, size) {
  const want = parseFloat(size);
  for (const part of String(stullerRow.SizeListPrices || "").split("|")) {
    const [key, value] = part.split("=");
    if (Number.isFinite(want) && parseFloat(key) === want && Number(value) > 0) return Number(value);
  }
  return null;
}

// The band sizes (numbers) that have a price in a Stuller row's SizePrices column.
function soldSizes(stullerRow) {
  const out = [];
  for (const part of String(stullerRow.SizePrices || "").split("|")) {
    const [key, value] = part.split("=");
    const n = parseFloat(key);
    if (Number.isFinite(n) && Number(value) > 0) out.push(n);
  }
  return out;
}

// The band size whose Stuller price a shop size takes: the size itself when Stuller sells it, else the category's neighbour
// size (5 -> 5.5, 7 -> 7.5) when sold, else (nearest categories) the nearest sold size, a tie going to the larger one.
// null when none applies (the shop then keeps its price).
export function pricedSizeFor(category, stullerRow, size) {
  if (stullerExactPriceAt(stullerRow, size) !== null) return size;
  const neighbour = (NEIGHBOUR_SIZE[category] || {})[parseFloat(size)];
  if (neighbour && stullerExactPriceAt(stullerRow, neighbour) !== null) return neighbour;
  if (!NEAREST_SIZE_CATEGORIES.has(category)) return null;
  const want = parseFloat(size);
  const sold = soldSizes(stullerRow);
  if (!Number.isFinite(want) || !sold.length) return null;
  const best = sold.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) || (Math.abs(b - want) === Math.abs(a - want) && b > a) ? b : a));
  return String(best);
}

// Categories whose product title in the shop CSV comes from Stuller.
const STULLER_TITLE_CATEGORIES = new Set([
  "womens-anniversary-band", "womens-classic-band", "lab-grown-diamond-wedding-bands", "contemporary-metal-bands",
]);
// Group names that say too little to be a title (or that several products share); those are named from the Description.
const GENERIC_GROUP_NAMES = new Set(["anniversary band", "flat band"]);
const LAB_GENERIC_GROUP_NAMES = new Set(["anniversary band", "contour band", "three-stone sculptural anniversary band"]);

// The product title of one Stuller row: its GroupDescription ("Paisley Anniversary Band"), except that
// - contemporary bands put the metal and width in front ("Titanium 6 mm Comfort-Fit European-Style Band");
// - "Anniversary Band" or "Flat Band" becomes the Description without metal, carat weight and size ("5 mm Flat Band",
//   "Natural Diamond Scattered Anniversary Band"), plus the stone shape if that still says nothing about the style;
// - lab-grown bands with a shared group name keep the carat weight and take the stone shape
//   ("1/4 CTW Lab-Grown Diamond Marquise Anniversary Band").
// null when the file has no GroupDescription (the shop title is then kept).
export function stullerTitle(stullerRow, category) {
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const group = clean(stullerRow.GroupDescription);
  if (!group) return null;
  const description = clean(stullerRow.Description);
  if (category === "contemporary-metal-bands") {
    const metal = /\b(Titanium|Zirconium|Cobalt|Tungsten)\b/i.exec(description)?.[1];
    const width = /([\d.]+) mm\b/i.exec(description)?.[1];
    return [metal, width && width + " mm", group].filter(Boolean).join(" ");
  }
  const lab = category === "lab-grown-diamond-wedding-bands";
  // Lab-grown titles always say so, to keep them apart from the natural diamond bands of the same group name.
  if (!(lab ? LAB_GENERIC_GROUP_NAMES : GENERIC_GROUP_NAMES).has(norm(group))) return lab ? "Lab-Grown " + group : group;
  let title = description.replace(/^(10K|14K|18K)\s+(White|Yellow|Rose)\s+Gold\s+|^Platinum\s+/i, "");
  if (!lab) title = title.replace(/^[\d\/ .-]*\s*CTW\s+/i, "").replace(/\s+Size\s+[\d.]+$/i, "");
  // "... / Natural Diamond / Straight Baguette / 2.3 X 1.2 Mm / ...": the shape follows the stone type.
  const parts = String(stullerRow.ShortDescription || "").split(" / ").map(clean);
  const stone = parts.findIndex((p) => /^(Natural|Lab-Grown) Diamond$/i.test(p));
  const shape = stone < 0 ? "" : parts[stone + 1];
  if (shape && norm(shape) !== "round" && (lab || norm(title) === "natural diamond anniversary band")) {
    title = title.replace(/(Natural|Lab-Grown) Diamond /i, (m) => m + shape + " ");
  }
  return title || null;
}

const photosOf = (row) =>
  String(row.ImageUrls || "")
    .split(" | ")
    .map((s) => s.trim())
    .filter(Boolean);

// The band sizes every product is sold in (5 to 10 in half steps).
export const BAND_SIZES = ["5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10"];

// Stuller's file has one row per metal. Returns { fields, rows } with one row per metal and band size, a BandSize
// column right after Metal, everything else repeated (Stuller prices a style by metal, not by size). Rows that
// already have a BandSize are left alone, so running it twice changes nothing.
export function expandBandSizes(fields, rows) {
  if (fields.includes("BandSize")) return { fields, rows };
  const at = fields.indexOf("Metal");
  const outFields = [...fields];
  outFields.splice(at === -1 ? outFields.length : at + 1, 0, "BandSize");
  const out = [];
  for (const row of rows) for (const size of BAND_SIZES) out.push({ ...row, BandSize: size });
  return { fields: outFields, rows: out };
}

// The order the shop lists the metals in: 14K White, Yellow, Rose, then 18K, then platinum.
export const METAL_ORDER = [
  "14K White Gold", "14K Yellow Gold", "14K Rose Gold",
  "18K White Gold", "18K Yellow Gold", "18K Rose Gold",
  "Platinum",
];

// Columns that belong to one variant row. Every other column (title, description, price, ...) is a product
// field and only the first row of a product carries it; "handle" is on every row.
const VARIANT_COLUMNS = new Set([
  "handle",
  "option1_name", "option1_value", "option2_name", "option2_value", "option3_name", "option3_value",
  "variant_sku", "variant_price", "variant_compare_at_price", "variant_inventory_quantity",
  "variant_weight", "variant_weight_unit", "variant_image_url", "variant_gallery_urls",
]);

// Puts the variant rows of each product in a fixed order: metal as listed in METAL_ORDER (any other value after
// them, in the order first seen), then band size 5, 5.5, ... 10. The database returns variants unordered, so an
// export can list sizes as 5, 5.5, 6, 10, 9.5, ... Returns a new array; products keep their place, and the
// product fields move to the new first row of the product so the file still imports the same way.
export function sortVariantRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.handle)) groups.set(row.handle, []);
    groups.get(row.handle).push(row);
  }
  const out = [];
  for (const group of groups.values()) {
    const head = group[0];
    const rank = new Map(METAL_ORDER.map((m, i) => [norm(m), i]));
    for (const row of group) {
      const key = norm(row.option1_value);
      if (!rank.has(key)) rank.set(key, rank.size);
    }
    const size = (row) => {
      const n = parseFloat(row.option2_value);
      return Number.isFinite(n) ? n : 0;
    };
    const sorted = [...group].sort(
      (a, b) => rank.get(norm(a.option1_value)) - rank.get(norm(b.option1_value)) || size(a) - size(b),
    );
    const first = sorted[0];
    if (first !== head) {
      for (const key of Object.keys(head)) {
        if (VARIANT_COLUMNS.has(key)) continue;
        first[key] = head[key];
        head[key] = "";
      }
    }
    out.push(...sorted);
  }
  return out;
}

// Stuller photo URLs already in the shop are from an earlier run and are replaced by this run's.
const isStullerUrl = (url) => /\/\/[^/]*stullercloud\.com\//i.test(url);

// The product's own photos: Stuller's photos of the first metal that has any (METAL_ORDER first, else the order of
// the shop rows), then the shop's own uploads. null when Stuller has no photo, so the shop photos stay as they are.
function productPhotos(productRows, byMetal, colorMap) {
  const metals = [...new Set(productRows.map((r) => norm(colorMap.get(norm(r.option1_value)) ?? r.option1_value)))];
  const ordered = [...METAL_ORDER.map(norm).filter((m) => metals.includes(m)), ...metals];
  const found = ordered.map((m) => byMetal.get(m)).find((row) => row && photosOf(row).length);
  if (!found) return null;
  const own = String(productRows[0].image_url || "")
    .split(";")
    .map((s) => s.trim())
    .filter((url) => url && !isStullerUrl(url));
  return [...new Set([...photosOf(found), ...own])];
}

export function applyStuller(rows, entries, getStullerRows, options) {
  const keepPrices = Boolean(options && options.keepPrices);
  const report = [];
  let changedVariants = 0;

  // Rows of one product are consecutive and share the handle; the first carries the product fields.
  const byHandle = new Map();
  for (const row of rows) {
    if (!byHandle.has(row.handle)) byHandle.set(row.handle, []);
    byHandle.get(row.handle).push(row);
  }

  for (const handle of entries.keys()) {
    if (!byHandle.has(handle)) report.push("!! " + handle + ": no such product in the shop");
  }

  for (const [handle, productRows] of byHandle) {
    const entry = entries.get(handle);
    if (!entry) {
      report.push("   " + handle + ": not in the map, copied unchanged");
      continue;
    }
    const byMetal = new Map();
    let base = null; // the row of the entry's own SKU, which names the product
    for (const s of getStullerRows(entry.category)) {
      if (s.SKU === entry.baseSku && s.BaseSku === entry.baseSku) base = s;
      if (s.BaseSku === entry.baseSku) byMetal.set(norm(s.Metal), s);
      // "extra": more Stuller SKUs of the same product, each for one shop Color (a metal Stuller sells under its own SKU).
      for (const x of entry.extra || []) if (s.BaseSku === x.sku) byMetal.set(norm(x.metal), s);
    }
    if (!byMetal.size) {
      report.push("!! " + handle + ": Stuller " + entry.baseSku + " not found in " + entry.category + ", copied unchanged");
      continue;
    }

    const title = base && STULLER_TITLE_CATEGORIES.has(entry.category) ? stullerTitle(base, entry.category) : null;
    if (title && productRows[0].title !== undefined) productRows[0].title = title;

    const exact = EXACT_SIZE_CATEGORIES.has(entry.category);
    // The shop price (14K level) of one metal row at one band size; null when classic Stuller has no such size.
    const fourteenShopPrice = (stullerRow, size) => {
      if (exact) {
        const at = pricedSizeFor(entry.category, stullerRow, size);
        const p = at === null ? null : stullerExactPriceAt(stullerRow, at);
        return p === null ? null : Math.round(shopPrice(p, stullerRow.Metal) * 100) / 100;
      }
      return Math.round((shopPrice(stullerPriceAt(stullerRow, stullerSize(size)), stullerRow.Metal) + oversizeExtra(size)) * 100) / 100;
    };
    // The shop "was" price of one 14K metal row at one band size when that size is on a Stuller deal, else null.
    const fourteenCompare = (stullerRow, size) => {
      if (!exact) return null;
      const at = pricedSizeFor(entry.category, stullerRow, size);
      if (at === null) return null;
      const used = stullerExactPriceAt(stullerRow, at);
      const list = stullerExactListPriceAt(stullerRow, at);
      if (used === null || list === null || !(list > used)) return null;
      return Math.round(shopPrice(list, stullerRow.Metal) * 100) / 100;
    };
    const compareOf = new Map(); // variant row -> its compare-at price (number) or null
    const missingSizes = new Map(); // metal -> sizes Stuller does not sell
    const left = new Set();
    const perMetal = new Map(); // metal -> { n, price, photos }
    const colorMap = new Map(Object.entries(entry.colors || {}).map(([k, v]) => [norm(k), v]));
    const platinumRows = [];
    for (const row of productRows) {
      const metal = row.option1_value;
      let source = byMetal.get(norm(colorMap.get(norm(metal)) ?? metal));
      let price;
      let compare = null;
      if (/^platinum$/i.test(String(metal || "").trim())) {
        // The price is set below from the 14K White Gold price; only the photos come from Stuller here.
        platinumRows.push({ row, photos: source ? photosOf(source) : [] });
        continue;
      }
      const eighteen = /^18K\s+(White|Yellow|Rose)\s+Gold$/i.exec(String(metal || "").trim());
      const fourteen = eighteen && byMetal.get(norm("14K " + eighteen[1] + " Gold"));
      if (fourteen) {
        const base = fourteenShopPrice(fourteen, row.option2_value);
        price = base === null ? null : Math.round((base + EIGHTEEN_K_EXTRA) * 100) / 100;
        const baseCompare = fourteenCompare(fourteen, row.option2_value);
        compare = baseCompare === null ? null : Math.round((baseCompare + EIGHTEEN_K_EXTRA) * 100) / 100;
        source = source || fourteen;
      } else if (source) {
        price = fourteenShopPrice(source, row.option2_value);
        compare = fourteenCompare(source, row.option2_value);
      } else {
        left.add(metal || "(no Color)");
        continue;
      }
      const photos = photosOf(source);
      if (price === null) {
        // Classic band size Stuller does not sell: the shop keeps its price; the photos are still updated.
        if (!missingSizes.has(metal)) missingSizes.set(metal, []);
        missingSizes.get(metal).push(row.option2_value);
        price = Number(row.variant_price);
      } else if (keepPrices) price = Number(row.variant_price);
      else {
        row.variant_price = price.toFixed(2);
        if (exact) {
          row.variant_compare_at_price = compare === null ? "" : compare.toFixed(2);
          compareOf.set(row, compare);
        }
      }
      row.variant_image_url = photos[0] || row.variant_image_url || "";
      row.variant_gallery_urls = photos.join(";");
      changedVariants += 1;
      const seen = perMetal.get(metal) || { n: 0, price, max: price, photos: photos.length };
      seen.n += 1;
      seen.price = Math.min(seen.price, price);
      seen.max = Math.max(seen.max, price);
      perMetal.set(metal, seen);
    }

    // Platinum = the 14K White Gold price of the same band size + $650 (whatever that price is now, whether it
    // came from Stuller or was left as is). Platinum photos come from Stuller's platinum when it has any.
    const whitePrice = new Map();
    const whiteCompare = new Map();
    for (const row of productRows) {
      if (/^14K\s+White\s+Gold$/i.test(String(row.option1_value || "").trim())) {
        whitePrice.set(row.option2_value + "|" + row.option3_value, Number(row.variant_price));
        whiteCompare.set(row.option2_value + "|" + row.option3_value, compareOf.get(row) ?? null);
      }
    }
    for (const { row, photos } of platinumRows) {
      let touched = false;
      if (photos.length) {
        row.variant_image_url = photos[0];
        row.variant_gallery_urls = photos.join(";");
        touched = true;
      }
      const white = whitePrice.get(row.option2_value + "|" + row.option3_value);
      if (!keepPrices && Number.isFinite(white) && white > 0) {
        row.variant_price = (Math.round((white + PLATINUM_EXTRA) * 100) / 100).toFixed(2);
        if (exact) {
          const whiteWas = whiteCompare.get(row.option2_value + "|" + row.option3_value);
          row.variant_compare_at_price = whiteWas ? (Math.round((whiteWas + PLATINUM_EXTRA) * 100) / 100).toFixed(2) : "";
        }
        touched = true;
      } else if (!keepPrices) {
        left.add("Platinum (no 14K White Gold price)");
      }
      if (!touched) continue;
      changedVariants += 1;
      const price = Number(row.variant_price);
      const seen = perMetal.get(row.option1_value) || { n: 0, price, max: price, photos: photos.length };
      seen.n += 1;
      seen.price = Math.min(seen.price, price);
      seen.max = Math.max(seen.max, price);
      perMetal.set(row.option1_value, seen);
    }

    const main = productRows[0].image_url === undefined ? null : productPhotos(productRows, byMetal, colorMap);
    if (main) productRows[0].image_url = main.join(";");

    // The product price is the lowest variant price (what the admin form does too).
    const prices = productRows.map((r) => Number(r.variant_price)).filter((n) => Number.isFinite(n) && n > 0);
    if (!keepPrices && prices.length && productRows[0].price !== undefined) {
      productRows[0].price = Math.min(...prices).toFixed(2);
    }

    report.push(handle + "  <-  Stuller " + entry.baseSku);
    for (const [metal, m] of perMetal) {
      const range = m.max > m.price ? m.price.toFixed(2) + " to " + m.max.toFixed(2) : m.price.toFixed(2);
      report.push("   " + metal + ": " + m.n + " variants -> " + range + ", " + m.photos + " photos");
    }
    for (const [metal, sizes] of missingSizes) {
      report.push("   " + metal + ": size " + sizes.join(", ") + " not sold by Stuller, price left as it is");
    }
    if (left.size) report.push("   left as is: " + [...left].join(", "));
  }

  return { report, changedVariants };
}
