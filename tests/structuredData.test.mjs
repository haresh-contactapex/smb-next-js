import test from "node:test";
import assert from "node:assert/strict";
import { productSchema, collectionSchema, breadcrumbSchema, serializeJsonLd, plainText } from "@/lib/shared/structuredData";
import { STRUCTURED_DATA_POLICY } from "@/config/structured-data.config";

const ctx = {
  origin: "https://www.shopweddingband.com",
  storeName: "Shop Wedding Band",
  currency: "USD",
  shipping: { flatRateFee: "5.99", freeShippingThreshold: "75", processingTimeDays: "3" },
  policy: STRUCTURED_DATA_POLICY,
};
const product = {
  handle: "titanium-band",
  title: "Titanium Band",
  description: "<p>Brushed &amp; comfort-fit.</p>",
  seoDescription: "",
  sku: "MBR-1",
  price: 288,
  images: ["/uploads/a.jpg", "blob:x"],
  options: [{ name: "Metal", values: ["Titanium"] }],
  variants: [{ price: 288, available: true }],
};

test("product schema carries the dynamic values", () => {
  const s = productSchema(product, ctx, { now: new Date("2026-12-14T00:00:00Z") });
  assert.equal(s["@type"], "Product");
  assert.deepEqual(s.image, ["https://www.shopweddingband.com/uploads/a.jpg"]);
  assert.equal(s.description, "Brushed & comfort-fit.");
  assert.equal(s.material, "Titanium");
  assert.equal(s.offers["@type"], "Offer");
  assert.equal(s.offers.price, "288.00");
  assert.equal(s.offers.priceValidUntil, "2027-12-14");
  assert.equal(s.offers.shippingDetails.shippingRate.value, "0.00");
  assert.equal(s.offers.shippingDetails.deliveryTime.handlingTime.maxValue, 3);
  assert.equal(s.aggregateRating, undefined);
});

test("differing variant prices make an AggregateOffer; stock and shipping follow the data", () => {
  const s = productSchema(
    { ...product, price: 40, variants: [{ price: 40, available: false }, { price: 60, available: false }] },
    ctx,
    { reviews: { count: 3, average: 4.666 } },
  );
  assert.equal(s.offers["@type"], "AggregateOffer");
  assert.equal(s.offers.lowPrice, "40.00");
  assert.equal(s.offers.highPrice, "60.00");
  assert.equal(s.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(s.offers.shippingDetails.shippingRate.value, "5.99");
  assert.deepEqual(s.aggregateRating, { "@type": "AggregateRating", ratingValue: "4.7", reviewCount: 3 });
});

test("collection, breadcrumb and serialization", () => {
  const c = collectionSchema({ slug: "men", name: "Men", description: "" }, [{ handle: "a", title: "A" }], ctx);
  assert.equal(c.mainEntity.itemListElement[0].url, "https://www.shopweddingband.com/products/a");
  assert.equal(breadcrumbSchema([{ label: "Home", href: "/" }], ctx), undefined);
  const b = breadcrumbSchema([{ label: "Home", href: "/" }, { label: "Men" }], ctx, "/collections/men");
  assert.equal(b.itemListElement[1].item, "https://www.shopweddingband.com/collections/men");
  assert.ok(!serializeJsonLd({ a: "</script>" }).includes("<"));
  assert.ok(plainText("x ".repeat(400)).length <= 300);
});
