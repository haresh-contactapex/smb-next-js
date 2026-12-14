// Fills Stuller prices and photo galleries into shop-format product rows. Shared by
// stuller-to-shop-csv.mjs (command line, works on an exported CSV) and stuller-sync-shop-csv.mjs (the
// nightly job, works on rows read from the shop database). Pure: no file, network or database access.
//
// rows            shop rows as objects keyed by column name (handle, price, option1_value, variant_price, ...)
// entries         Map of shop handle -> { category, baseSku, colors? } (see stuller-map.json)
// getStullerRows  (category) => rows of that category's Stuller file (columns BaseSku, Metal, Price, ImageUrls)
//
// For each variant of a mapped product whose Color (the metal) exists at Stuller:
//   variant_price        = Stuller price x 1.5 (+ $650 for platinum), 2 decimals
//   variant_image_url    = first Stuller photo of that metal
//   variant_gallery_urls = all Stuller photos of that metal, ";"-separated
// 18K White/Yellow/Rose = the same color's 14K shop price + $450, with the Stuller 18K photos when there are
// any, else that color's 14K photos. The product-level price becomes the lowest variant price.
// "colors" in an entry maps a shop Color value to a Stuller Metal where the names differ.
// Everything else is left as it is, and so is any metal Stuller lacks. options.keepPrices = photos only.

const EIGHTEEN_K_EXTRA = 450;
const norm = (s) => String(s || "").trim().toLowerCase();

export function shopPrice(stullerPrice, metal) {
  let price = Number(stullerPrice) * 1.5;
  if (/18K/i.test(metal)) price += 450;
  else if (/platinum/i.test(metal)) price += 650;
  return Math.round(price * 100) / 100;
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
    for (const s of getStullerRows(entry.category)) {
      if (s.BaseSku === entry.baseSku) byMetal.set(norm(s.Metal), s);
    }
    if (!byMetal.size) {
      report.push("!! " + handle + ": Stuller " + entry.baseSku + " not found in " + entry.category + ", copied unchanged");
      continue;
    }

    const left = new Set();
    const perMetal = new Map(); // metal -> { n, price, photos }
    const colorMap = new Map(Object.entries(entry.colors || {}).map(([k, v]) => [norm(k), v]));
    for (const row of productRows) {
      const metal = row.option1_value;
      let source = byMetal.get(norm(colorMap.get(norm(metal)) ?? metal));
      let price;
      const eighteen = /^18K\s+(White|Yellow|Rose)\s+Gold$/i.exec(String(metal || "").trim());
      const fourteen = eighteen && byMetal.get(norm("14K " + eighteen[1] + " Gold"));
      if (fourteen) {
        price = Math.round((shopPrice(fourteen.Price, fourteen.Metal) + EIGHTEEN_K_EXTRA) * 100) / 100;
        source = source || fourteen;
      } else if (source) {
        price = shopPrice(source.Price, source.Metal);
      } else {
        left.add(metal || "(no Color)");
        continue;
      }
      const photos = photosOf(source);
      if (keepPrices) price = Number(row.variant_price);
      else row.variant_price = price.toFixed(2);
      row.variant_image_url = photos[0] || row.variant_image_url || "";
      row.variant_gallery_urls = photos.join(";");
      changedVariants += 1;
      const seen = perMetal.get(metal) || { n: 0, price, photos: photos.length };
      seen.n += 1;
      perMetal.set(metal, seen);
    }

    // The product price is the lowest variant price (what the admin form does too).
    const prices = productRows.map((r) => Number(r.variant_price)).filter((n) => Number.isFinite(n) && n > 0);
    if (!keepPrices && prices.length && productRows[0].price !== undefined) {
      productRows[0].price = Math.min(...prices).toFixed(2);
    }

    report.push(handle + "  <-  Stuller " + entry.baseSku);
    for (const [metal, m] of perMetal) {
      report.push("   " + metal + ": " + m.n + " variants -> " + m.price.toFixed(2) + ", " + m.photos + " photos");
    }
    if (left.size) report.push("   left as is: " + [...left].join(", "));
  }

  return { report, changedVariants };
}
