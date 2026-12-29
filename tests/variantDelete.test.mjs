// Deleting single variant combinations: the admin form must not bring them back, and the
// storefront must not offer values that no variant has.
import test from "node:test";
import assert from "node:assert/strict";
import { buildProductFromData, regenerateVariants } from "@/components/add-product/helpers";
import { availableValues, optionChoices, selectValue } from "@/lib/shared/cart";

const color = { name: "Color", values: ["White", "Rose"] };
const size = { name: "Size", values: ["5", "5.5", "6"] };
const options = [color, size];
const label = (variant) => Object.values(variant.options).join("/");
const all = () => regenerateVariants(options, [], "RING").map((v) => ({ ...v, price: "10" }));
const without = (variants, ...labels) => variants.filter((v) => !labels.includes(label(v)));
const saved = () => without(all(), "White/5.5");

test("a deleted combination stays deleted when the product is opened again", () => {
  const product = buildProductFromData({ options, variants: saved() });
  assert.deepEqual(product.variants.map(label), saved().map(label));
});

test("new products and variantDefaults data still get every combination", () => {
  assert.equal(buildProductFromData({ options }).variants.length, 6);
  assert.equal(buildProductFromData({ options, variants: saved(), variantDefaults: { price: "5" } }).variants.length, 6);
});

test("adding a value or a third option keeps the deletion", () => {
  const moreSizes = [color, { name: "Size", values: [...size.values, "7"] }];
  const afterSize = regenerateVariants(moreSizes, saved(), "RING", options);
  assert.deepEqual(afterSize.map(label), ["White/5", "White/6", "White/7", "Rose/5", "Rose/5.5", "Rose/6", "Rose/7"]);

  const width = (...values) => [...options, { name: "Width", values }];
  const oneWidth = regenerateVariants(width("2 mm"), saved(), "RING", options);
  const twoWidths = regenerateVariants(width("2 mm", "5 mm"), oneWidth, "RING", width("2 mm"));
  assert.equal(twoWidths.length, 10);
  assert.ok(!twoWidths.some((v) => v.options.Color === "White" && v.options.Size === "5.5"));
});

test("removing an option or removing and re-adding a value", () => {
  assert.deepEqual(regenerateVariants([color], saved(), "RING", options).map(label), ["White", "Rose"]);
  const fewer = [color, { name: "Size", values: ["5", "6"] }];
  const removed = regenerateVariants(fewer, saved(), "RING", options);
  assert.equal(regenerateVariants(options, removed, "RING", fewer).length, 6);
});

test("restoring a row brings its data back with a unique id", () => {
  const rows = all();
  const restored = regenerateVariants(options, [rows[1], ...saved()], "RING");
  assert.equal(restored.length, 6);
  assert.equal(restored[1].price, "10");
  assert.equal(new Set(restored.map((v) => v.id)).size, 6);
});

const shop = (variants) => ({ options, variants: variants.map((v) => ({ ...v, available: true })) });

test("the storefront only offers values that have a variant", () => {
  const product = shop(without(all(), "White/5.5"));
  assert.deepEqual(availableValues(product, { Color: "White", Size: "5" }, size), ["5", "6"]);
  assert.deepEqual(availableValues(product, { Color: "Rose", Size: "5" }, size), ["5", "5.5", "6"]);
  assert.deepEqual(availableValues(product, { Color: "White", Size: "5" }, color), ["White", "Rose"]);
  assert.deepEqual(optionChoices(product, product.variants[0], size).map((c) => c.value), ["5", "6"]);
  // Rose / 5.5 in the cart: White isn't made in 5.5, so the color list leaves it out.
  const rose55 = product.variants.find((v) => label(v) === "Rose/5.5");
  assert.deepEqual(optionChoices(product, rose55, color).map((c) => c.value), ["Rose"]);
});

test("switching color moves to a size that exists, keeping it when it can", () => {
  const product = shop(without(all(), "White/5.5"));
  assert.deepEqual(selectValue(product, { Color: "Rose", Size: "6" }, "Color", "White"), { Color: "White", Size: "6" });
  assert.deepEqual(selectValue(product, { Color: "Rose", Size: "5.5" }, "Color", "White"), { Color: "White", Size: "5" });
});

test("a product without variants keeps every value", () => {
  assert.deepEqual(availableValues({ options, variants: [] }, {}, size), size.values);
});
