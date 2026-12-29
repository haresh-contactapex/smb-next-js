/**
 * Pure helpers behind the Add Product form, ported 1:1 from the
 * admin-dashboard-template add-product.html prototype's inline script.
 */

import { normalizeEngravingMode } from "@/lib/engravingRules";
import { slugify } from "@/lib/shared/slug";

export { slugify };

export function toNumber(str) {
  const n = parseFloat(String(str).replace(/[^0-9.\-]/g, ""));
  return isNaN(n) ? 0 : n;
}

export function sanitizeDecimal(value) {
  const digitsAndDots = String(value).replace(/[^0-9.]/g, "");
  const firstDot = digitsAndDots.indexOf(".");
  if (firstDot === -1) return digitsAndDots;
  return digitsAndDots.slice(0, firstDot + 1) + digitsAndDots.slice(firstDot + 1).replace(/\./g, "");
}

export function sanitizeInteger(value) {
  return String(value).replace(/[^0-9]/g, "");
}

export function stripHtml(html) {
  return html ? html.replace(/<[^>]*>/g, "") : "";
}

// A media item / variant image picked in this session carries its File until
// it's uploaded on save. A blob: URL *without* a File is a dead preview link
// from a product saved before uploads existed — it can't be recovered and
// must be removed and re-uploaded.
export function isPendingUpload(item) {
  return Boolean(item?.file);
}

export function isMissingUpload(item) {
  return Boolean(item) && !item.file && /^(blob|data):/i.test(String(item.url || ""));
}

export function newAttributeId() {
  return "attr_" + Math.random().toString(36).slice(2, 10);
}

// Maps Settings -> Products' Default Product Status ("active" / "draft")
// to this form's status enum ("ACTIVE" / "DRAFT" / "ARCHIVED" — see
// StatusSidebar). Falls back to "ACTIVE" for an unrecognized/missing value.
const SETTINGS_STATUS_TO_PRODUCT_STATUS = { active: "ACTIVE", draft: "DRAFT" };

export function productStatusFromSettings(defaultProductStatus) {
  return SETTINGS_STATUS_TO_PRODUCT_STATUS[defaultProductStatus] || "ACTIVE";
}

export function cartesian(arrays) {
  return arrays.reduce((acc, curr) => acc.flatMap((a) => curr.map((c) => [...a, c])), [[]]);
}

export function variantKey(optionsObj, orderedNames) {
  return orderedNames.map((n) => `${n}:${optionsObj[n]}`).join("|");
}

const MAX_SKU_LENGTH = 12;

function shortCode(str, maxLen) {
  return String(str || "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, maxLen);
}

// Abbreviates one option value (e.g. "14K White Gold") down to a few
// characters: short/numeric-led words are kept whole (e.g. "14K"), other
// words are reduced to their initial — except when the value is a single
// word, where a few characters are kept so it stays recognizable.
function abbreviateOptionValue(value) {
  const words = String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words
    .map((word) => {
      const alnum = word.replace(/[^A-Za-z0-9]/g, "");
      if (!alnum) return "";
      if (/^[0-9]/.test(alnum) || alnum.length <= 3) return alnum.toUpperCase();
      return words.length === 1 ? alnum.slice(0, 4).toUpperCase() : alnum[0].toUpperCase();
    })
    .join("");
}

// Builds a short, human-readable SKU per combo (the product's own SKU
// field, first 4 characters, + each option value's abbreviation, e.g.
// main SKU "BAG-001" + "14K White Gold" + "5" -> "BAG014KWG5"), capped
// at MAX_SKU_LENGTH and de-duplicated within this batch so two combos
// never produce the same code (product_variants.sku is globally unique).
function buildVariantSkus(combos, orderedNames, productSku) {
  const prefix = shortCode(productSku, 4) || "PRD";
  const seen = new Map();

  return combos.map((combo) => {
    const optionCode = orderedNames.map((name) => abbreviateOptionValue(combo[name])).join("");
    const base = (prefix + optionCode).slice(0, MAX_SKU_LENGTH);
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    if (count === 0) return base;

    const suffix = String(count + 1);
    return base.slice(0, MAX_SKU_LENGTH - suffix.length) + suffix;
  });
}

// Whether the admin had deleted this combination. Only the part of it that existed before this
// change is looked at: if no variant had those values together, it was deleted and must not come
// back. A combination made of brand new values is not "deleted", so new values still add rows.
function wasRemoved(combo, previousOptions, previousVariants) {
  const known = Object.entries(combo).filter(([name, value]) =>
    previousOptions.some((o) => o.name === name && o.values.includes(value))
  );
  return known.length > 0 && !previousVariants.some((v) => known.every(([name, value]) => v.options[name] === value));
}

// Variants are every combination of the option values, minus the ones the admin deleted.
// `previousOptions` are the options `existingVariants` were made from; leave it out to get every
// combination (a new product, or restoring deleted ones).
export function regenerateVariants(options, existingVariants, productSku, previousOptions) {
  const validOptions = options.filter((o) => o.name && o.values.length);
  const orderedNames = validOptions.map((o) => o.name);

  // Stored variants arrive with their option keys in whatever order the database
  // returned the rows ({ "Band Size": "5", Color: "..." } as often as the other
  // way round), so they're matched by option name, never by key order. A variant
  // is only reusable when it spans exactly the current options.
  const oldByKey = {};
  existingVariants.forEach((v) => {
    const spansCurrentOptions =
      Object.keys(v.options).length === orderedNames.length &&
      orderedNames.every((name) => v.options[name] !== undefined);
    if (spansCurrentOptions) oldByKey[variantKey(v.options, orderedNames)] = v;
  });

  let combos;
  if (validOptions.length === 0) {
    combos = [];
  } else {
    const valueSets = validOptions.map((o) => o.values.map((v) => [o.name, v]));
    combos = cartesian(valueSets).map((pairs) => Object.fromEntries(pairs));
    if (previousOptions) {
      const kept = combos.filter((combo) => !wasRemoved(combo, previousOptions, existingVariants));
      // Nothing left would mean the stored variants don't match the options at all; show every row instead.
      if (kept.length) combos = kept;
    }
  }

  // Resolve which combos reuse an existing variant *before* minting ids for the
  // rest, so a freshly-generated id can never collide with one a reused variant
  // already holds (both are otherwise derived from the same index sequence).
  const matched = combos.map((combo) => oldByKey[variantKey(combo, orderedNames)] || null);
  const usedIds = new Set(matched.filter(Boolean).map((v) => v.id));

  let counter = 0;
  function nextId() {
    let id;
    do {
      counter += 1;
      id = "variant_" + String(counter).padStart(3, "0");
    } while (usedIds.has(id));
    usedIds.add(id);
    return id;
  }

  const skus = buildVariantSkus(combos, orderedNames, productSku);
  const assignedIds = new Set();
  return combos.map((combo, i) => {
    const existing = matched[i];
    // Same values, but keyed in option order so the row label ("14K White Gold / 5") is stable.
    // A restored row can carry an id that a newer row took meanwhile; it then gets a fresh one.
    if (existing) {
      const id = assignedIds.has(existing.id) ? nextId() : existing.id;
      assignedIds.add(id);
      return { ...existing, id, options: combo };
    }
    return {
      id: nextId(),
      options: combo,
      price: "",
      compare_at_price: "",
      sku: skus[i],
      inventory_quantity: 0,
      inventory_management: false,
      weight: "",
      weight_unit: "kg",
      image: null,
    };
  });
}

// A product's category paths ("Parent > Child"), in order and without repeats.
// Data from the API carries `categories`; older shapes (the sample product, a
// pasted payload) only have the single `category` string.
function categoriesFromData(data) {
  const raw = data.categories?.length ? data.categories : data.category ? [data.category] : [];
  const seen = new Set();
  return raw
    .map((path) => String(path || "").trim())
    .filter((path) => {
      const key = path.toLowerCase();
      if (!path || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function buildProductFromData(data = {}) {
  const title = data.title || "";
  const handle = data.handle || slugify(title);
  const options = (data.options || []).map((o) => ({ ...o, values: [...o.values] }));
  // Saved variants are the whole truth: a combination that is missing from them was deleted.
  // Data with `variantDefaults` describes every combination, so nothing counts as deleted there.
  const savedOptions = data.variants?.length && !data.variantDefaults ? options : undefined;
  let variants = regenerateVariants(options, data.variants || [], data.sku || "", savedOptions);

  if (data.variantDefaults) {
    variants = variants.map((v) => ({
      ...v,
      price: data.variantDefaults.price ?? v.price,
      inventory_quantity: data.variantDefaults.inventory_quantity ?? v.inventory_quantity,
      weight: data.variantDefaults.weight ?? v.weight,
      weight_unit: data.variantDefaults.weight_unit ?? v.weight_unit,
    }));
  }

  return {
    title,
    body_html: data.body_html || "",
    product_type: data.product_type || "",
    categories: categoriesFromData(data),
    collections: [...(data.collections || [])],
    tags: [...(data.tags || [])],
    handle,
    handleTouched: !!data.handle,
    status: data.status || "ACTIVE",
    // "inherit" | "enabled" | "disabled": this product's own engraving setting (see EngravingSidebar).
    engraving_mode: normalizeEngravingMode(data.engraving_mode),
    price: data.price || "",
    compare_at_price: data.compare_at_price || "",
    charge_tax: data.charge_tax !== undefined ? data.charge_tax : true,
    cost_per_item: data.cost_per_item || "",
    track_quantity: data.track_quantity !== undefined ? data.track_quantity : false,
    sku: data.sku || "",
    barcode: data.barcode || "",
    physical_product: data.physical_product !== undefined ? data.physical_product : true,
    weight: data.weight !== undefined && data.weight !== "" ? String(data.weight) : "",
    weight_unit: data.weight_unit || "kg",
    hs_code: data.hs_code || "",
    options,
    variants,
    seo: { title: data.seo?.title || "", description: data.seo?.description || "" },
    media: (data.media || []).map((m) => ({ ...m })),
    // Freeform admin-defined Label/Value pairs — no predefined fields, so
    // this is just whatever rows came back from the server (or [] for a new
    // product). Each row needs a stable client-side id for React/list state
    // even before it's ever been saved.
    attributes: (data.attributes || []).map((a) => ({
      id: a.id || newAttributeId(),
      label: a.label || "",
      value: a.value || "",
    })),
  };
}

export function assembleProduct(product) {
  const price = toNumber(product.price);
  const cost = toNumber(product.cost_per_item);
  return {
    id: "product_" + Date.now().toString(36),
    title: product.title,
    body_html: product.body_html,
    product_type: product.product_type,
    // `category` is the primary (first) category; `categories` is every one.
    category: product.categories[0] || "",
    categories: product.categories,
    collections: product.collections,
    tags: product.tags,
    handle: product.handle,
    status: product.status,
    engraving_mode: normalizeEngravingMode(product.engraving_mode),
    pricing: {
      price: product.price,
      compare_at_price: product.compare_at_price,
      charge_tax: product.charge_tax,
      cost_per_item: product.cost_per_item,
      profit: Number((price - cost).toFixed(2)),
      margin_percent: price > 0 ? Number((((price - cost) / price) * 100).toFixed(1)) : 0,
    },
    inventory: {
      track_quantity: product.track_quantity,
      sku: product.sku,
      barcode: product.barcode,
    },
    shipping: {
      physical_product: product.physical_product,
      weight: product.weight === "" ? "" : Number(product.weight),
      weight_unit: product.weight_unit,
      hs_code: product.hs_code,
    },
    options: product.options
      .filter((o) => o.name && o.values.length)
      .map((o) => ({ id: o.id, name: o.name, values: o.values })),
    variants: product.variants.map((v) => ({
      id: v.id,
      options: v.options,
      price: v.price,
      compare_at_price: v.compare_at_price,
      sku: v.sku,
      inventory_quantity: Number(v.inventory_quantity) || 0,
      inventory_management: !!v.inventory_management,
      weight: v.weight === "" ? "" : Number(v.weight),
      weight_unit: v.weight_unit,
      image: v.image ? { url: v.image.url, name: v.image.name || null } : null,
    })),
    seo: {
      // products.seo_title is VARCHAR(70); a long product title would be rejected.
      title: (product.seo.title || product.title).slice(0, 70),
      description: product.seo.description || stripHtml(product.body_html).slice(0, 180),
    },
    media: product.media.map((m) => ({ type: m.type, url: m.url, name: m.name })),
    attributes: product.attributes
      .filter((a) => a.label.trim())
      .map((a) => ({ label: a.label, value: a.value })),
  };
}
