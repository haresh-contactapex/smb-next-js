// The "update existing products" half of the CSV import. A product whose handle is already in the shop
// gets the values that come from the supplier (Stuller) written over it: title, variant price and
// compare-at price, variant photo and gallery, the product price (the lowest variant price) and the product
// photos (image_url, in that order; an empty cell keeps them, videos are kept).
// Everything else (stock, SKUs, description, categories, tags, SEO, status, URL) is left alone, and no
// variant is added or removed. updateProduct() is deliberately not used: it replaces every
// child row, which would give the variants new ids and reset whatever the file does not carry.

import { sql, withTransaction } from "./db";
import { MAX_TITLE_LENGTH } from "./shared/product";
import { roundUpToValidPrice } from "./shared/priceRounding";

const text = (value) => String(value ?? "").trim();

function positivePrice(value, field) {
  const n = Number(text(value));
  if (!text(value) || !Number.isFinite(n) || n <= 0) throw new Error(`${field} must be a number above 0`);
  return roundUpToValidPrice(n); // the store's x5.99 / x9.99 rule, whatever the file says
}

function compareAt(value, field) {
  if (!text(value)) return null; // an emptied cell ends the "was" price
  return positivePrice(value, field);
}

const sameMoney = (a, b) => (a === null || b === null ? a === b : Math.abs(Number(a) - Number(b)) < 0.005);
const sameList = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

// Reads and checks everything the group wants to change, so a bad row changes nothing at all.
const list = (value) =>
  text(value)
    .split(";")
    .map((url) => url.trim())
    .filter((url) => url && !/^(blob|data):/i.test(url));

function readChanges(rows) {
  const first = rows[0].row;
  const title = text(first.title);
  if (!title) throw new Error(`row ${rows[0].rowNumber}: title is required`);
  if (title.length > MAX_TITLE_LENGTH) throw new Error(`title must be ${MAX_TITLE_LENGTH} characters or fewer`);

  const photos = list(first.image_url);
  const variantRows = rows.filter(({ row }) => text(row.option1_name));
  if (!variantRows.length) {
    return { title, photos, price: positivePrice(first.price, `row ${rows[0].rowNumber}: price`), variants: [] };
  }

  const variants = variantRows.map(({ row, rowNumber }) => {
    const sku = text(row.variant_sku);
    if (!sku) throw new Error(`row ${rowNumber}: variant_sku is required for a variant row`);
    return {
      sku,
      price: positivePrice(row.variant_price, `row ${rowNumber}: variant_price`),
      // undefined = the file has no such column, so the shop value stays.
      compareAtPrice:
        row.variant_compare_at_price === undefined
          ? undefined
          : compareAt(row.variant_compare_at_price, `row ${rowNumber}: variant_compare_at_price`),
      image: text(row.variant_image_url),
      gallery: list(row.variant_gallery_urls),
    };
  });
  return { title, photos, price: null, variants };
}

// Makes the product's images the file's list, in its order. Videos stay, after the images.
async function replacePhotos(productId, photos) {
  if (!photos.length) return false;
  const media = await sql`SELECT id, type, url, name FROM product_media WHERE product_id = ${productId} ORDER BY position`;
  const images = media.filter((m) => m.type === "image");
  if (sameList(images.map((m) => m.url), photos)) return false;

  const names = new Map(images.map((m) => [m.url, m.name]));
  await sql`DELETE FROM product_media WHERE product_id = ${productId} AND type = 'image'`;
  for (const [position, url] of photos.entries()) {
    await sql`
      INSERT INTO product_media (product_id, type, url, name, position)
      VALUES (${productId}, 'image', ${url}, ${names.get(url) ?? null}, ${position})
    `;
  }
  for (const [i, video] of media.filter((m) => m.type !== "image").entries()) {
    await sql`UPDATE product_media SET position = ${photos.length + i} WHERE id = ${video.id}`;
  }
  return true;
}

// Updates the product that has this handle. Returns null when there is none (the caller then creates it),
// otherwise { changed, unknownSkus } where unknownSkus are the file's variants the product does not have.
export async function updateProductFromRows(handle, rows) {
  return withTransaction(async () => {
    const [product] = await sql`SELECT id, title, price FROM products WHERE handle = ${handle} FOR UPDATE`;
    if (!product) return null;

    const changes = readChanges(rows);
    const current = await sql`
      SELECT id, sku, price, compare_at_price, image_url, gallery_urls
      FROM product_variants WHERE product_id = ${product.id}
    `;
    if (current.length && !changes.variants.length) {
      throw new Error("the product has variants in the shop but the file has no variant rows for it");
    }

    const bySku = new Map();
    for (const variant of current) {
      if (!variant.sku) continue;
      if (bySku.has(variant.sku)) throw new Error(`the shop has two variants with SKU ${variant.sku}`);
      bySku.set(variant.sku, variant);
    }

    let changed = false;
    const unknownSkus = [];
    for (const next of changes.variants) {
      const now = bySku.get(next.sku);
      if (!now) {
        unknownSkus.push(next.sku);
        continue;
      }
      const compare = next.compareAtPrice === undefined ? now.compare_at_price : next.compareAtPrice;
      const image = next.image || now.image_url;
      const nowGallery = now.gallery_urls || [];
      const gallery = next.gallery.length ? next.gallery : nowGallery;
      if (
        sameMoney(now.price, next.price) &&
        sameMoney(now.compare_at_price, compare) &&
        image === now.image_url &&
        sameList(gallery, nowGallery)
      ) {
        continue;
      }
      await sql`
        UPDATE product_variants
        SET price = ${next.price}, compare_at_price = ${compare}, image_url = ${image}, gallery_urls = ${gallery},
            updated_at = now()
        WHERE id = ${now.id}
      `;
      changed = true;
    }

    if (await replacePhotos(product.id, changes.photos)) changed = true;

    let price = changes.price;
    if (current.length) {
      const [lowest] = await sql`SELECT MIN(price) AS price FROM product_variants WHERE product_id = ${product.id}`;
      price = lowest.price;
    } else if (changes.variants.length) {
      throw new Error("the file has variant rows but the product has no variants in the shop");
    }

    if (product.title !== changes.title || !sameMoney(product.price, price)) {
      await sql`UPDATE products SET title = ${changes.title}, price = ${price}, updated_at = now() WHERE id = ${product.id}`;
      changed = true;
    }

    return { changed, unknownSkus };
  });
}
