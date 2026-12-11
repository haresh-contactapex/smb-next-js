// Pure CSV layout for the product export: shared by the server (full export)
// and the export page, which assembles the file in the browser from batches
// of rows so it can show progress. No React, DOM or server imports.

// Same column set src/lib/productImport.js reads — a file exported here can
// be re-imported unchanged, including variable products (see
// docs/category-product/workflow.md's "Import Products (CSV)" section for
// the shared column contract).
export const BASE_CSV_COLUMNS = [
  "handle",
  "title",
  "sku",
  "price",
  "compare_at_price",
  "cost_per_item",
  "barcode",
  "description",
  "category",
  "product_type",
  "tags",
  "collections",
  "status",
  "charge_tax",
  "track_quantity",
  "physical_product",
  "weight",
  "weight_unit",
  "hs_code",
  "image_url",
  "seo_title",
  "seo_description",
  "option1_name",
  "option1_value",
  "option2_name",
  "option2_value",
  "option3_name",
  "option3_value",
  "variant_sku",
  "variant_price",
  "variant_compare_at_price",
  "variant_inventory_quantity",
  "variant_weight",
  "variant_weight_unit",
  "variant_image_url",
  "variant_gallery_urls",
];

// attribute1_label, attribute1_value, attribute2_label, ... — sized to the
// product with the most attributes (never fewer than one pair, so the columns
// are always visible), appended after the fixed columns so existing column
// positions don't shift.
export function buildCsvColumns(attributeCount) {
  const attributeColumns = [];
  for (let n = 1; n <= attributeCount; n++) {
    attributeColumns.push(`attribute${n}_label`, `attribute${n}_value`);
  }
  return [...BASE_CSV_COLUMNS, ...attributeColumns];
}

function toCsvField(value) {
  const str = String(value ?? "");
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function rowToCsvLine(columns, rowFields) {
  return columns.map((col) => toCsvField(rowFields[col])).join(",");
}

// rows: field objects keyed by column name (see productLevelFields in
// src/lib/productExport.js); attributeCount sizes the attributeN_* columns.
export function buildProductsCsv(rows, attributeCount) {
  const columns = buildCsvColumns(Math.max(1, attributeCount || 1));
  const lines = [columns.join(","), ...rows.map((row) => rowToCsvLine(columns, row))];
  return lines.join("\r\n") + "\r\n";
}

// "2026-12-02-153045" — date and time to the second in the runtime's local
// zone, so a file exported twice in a day gets two distinct names. The export
// page calls this in the browser (the staff member's own clock); the server
// uses it for the one-shot GET.
export function exportTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
