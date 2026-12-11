import { listProducts, getProductById } from "./products";
import { buildProductsCsv } from "./shared/productExportCsv";

const MAX_OPTION_DIMENSIONS = 3;

function productLevelFields(product) {
  const attributeFields = {};
  product.attributes.forEach((attribute, i) => {
    attributeFields[`attribute${i + 1}_label`] = attribute.label;
    attributeFields[`attribute${i + 1}_value`] = attribute.value;
  });

  return {
    ...attributeFields,
    handle: product.handle,
    title: product.title,
    sku: product.sku,
    price: product.price,
    compare_at_price: product.compare_at_price,
    cost_per_item: product.cost_per_item,
    barcode: product.barcode,
    description: product.body_html,
    category: product.category,
    product_type: product.product_type,
    tags: product.tags.join(";"),
    collections: product.collections.join(";"),
    status: product.status,
    charge_tax: product.charge_tax ? "true" : "false",
    track_quantity: product.track_quantity ? "true" : "false",
    physical_product: product.physical_product ? "true" : "false",
    weight: product.weight,
    weight_unit: product.weight_unit,
    hs_code: product.hs_code,
    image_url: product.media
      .filter((m) => m.type === "image")
      .map((m) => m.url)
      .join(";"),
    seo_title: product.seo.title,
    seo_description: product.seo.description,
  };
}

// One product -> one CSV row (simple product) or one row per variant
// (variable product, all sharing `handle`) — the mirror image of
// buildOptionsAndVariants()/mapGroupToProductPayload() in productImport.js.
function buildRowsForProduct(product) {
  const base = productLevelFields(product);

  if (!product.variants.length) {
    return [base];
  }

  // Assigns option1/option2/option3 by the product's own option order
  // (product.options is ORDER BY position), not by iterating each variant's
  // own options object — getProductById's variant-option-values query has no
  // ORDER BY, so that per-variant key order isn't reliably the same from one
  // variant to the next and would otherwise make option1 mean a different
  // option on different rows of the same product.
  const orderedOptionNames = product.options.slice(0, MAX_OPTION_DIMENSIONS).map((o) => o.name);

  return product.variants.map((variant, i) => {
    const dims = {};
    orderedOptionNames.forEach((name, d) => {
      if (!(name in (variant.options || {}))) return;
      dims[`option${d + 1}_name`] = name;
      dims[`option${d + 1}_value`] = variant.options[name];
    });

    return {
      // Only the first variant row repeats the product-level columns —
      // every other row just carries `handle` so the importer groups them
      // back into one product.
      ...(i === 0 ? base : { handle: base.handle }),
      ...dims,
      variant_sku: variant.sku,
      variant_price: variant.price,
      variant_compare_at_price: variant.compare_at_price,
      variant_inventory_quantity: variant.inventory_quantity,
      variant_weight: variant.weight,
      variant_weight_unit: variant.weight_unit,
      variant_image_url: variant.image?.url || "",
      // Every photo of the variant, ";"-separated like image_url.
      variant_gallery_urls: (variant.gallery || []).join(";"),
    };
  });
}

// Ids of the products an export covers (the chosen categories and their
// descendants, or everything when none are given), grouped by (primary)
// category so a multi-category export reads as one block per category
// instead of interleaving them — listProducts() orders by created_at, which
// mixes categories together whenever their products were added around the
// same time. Array.prototype.sort is stable, so products that share a
// category keep their created_at order within their group.
export async function listExportProductIds(categoryIds = null) {
  const summaries = await listProducts(categoryIds);
  const sorted = [...summaries].sort((a, b) => a.category.localeCompare(b.category));
  return sorted.map((summary) => summary.id);
}

// The CSV rows for a batch of product ids (one row per simple product, one per
// variant otherwise) plus the most attributes any of them has, so the caller
// can size the attributeN_* columns once it has every batch.
export async function exportProductRows(ids) {
  const rows = [];
  let attributeCount = 1;

  for (const id of ids) {
    const product = await getProductById(id);
    if (!product) continue;
    attributeCount = Math.max(attributeCount, product.attributes.length);
    rows.push(...buildRowsForProduct(product));
  }

  return { rows, attributeCount };
}

export async function exportProductsToCsv(categoryIds = null) {
  const ids = await listExportProductIds(categoryIds);
  const { rows, attributeCount } = await exportProductRows(ids);
  return { csv: buildProductsCsv(rows, attributeCount), productCount: ids.length };
}
