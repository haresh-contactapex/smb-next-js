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

test("organization uses settings when present and the brand fallbacks otherwise", async () => {
  const { siteSchema } = await import("@/lib/shared/structuredData");
  const org = (c) => siteSchema(c, {})["@graph"][0];
  const fallback = org(ctx);
  assert.equal(fallback.foundingDate, "2001");
  assert.equal(fallback.parentOrganization.name, "MyBridalRing.com");
  assert.equal(fallback.contactPoint.telephone, "+1-213-290-9999");
  assert.equal(fallback.sameAs.length, 4);
  assert.equal(fallback.logo, "https://www.shopweddingband.com/uploads/2026/11/181cf6b6-d81b-48e6-af02-6f6b281cef55.png");
  const set = org({ ...ctx, sameAs: ["https://x.com/a"], contact: { email: "e@x.com", phone: "" }, logoUrl: "/l.png" });
  assert.deepEqual(set.sameAs, ["https://x.com/a"]);
  assert.equal(set.contactPoint.email, "e@x.com");
  assert.equal(set.logo, "https://www.shopweddingband.com/l.png");
});

test("blog post and listing schema", async () => {
  const { blogPostingSchema, blogListingSchema } = await import("@/lib/shared/structuredData");
  const post = { slug: "p", title: "T", categorySlug: "c", category: "Cat", excerpt: "E", author: "", tags: ["a", "b"], publishedOn: "2026-01-02", updatedAt: "2026-02-03T00:00:00.000Z", featuredImageUrl: "/u/i.jpg" };
  const s = blogPostingSchema(post, ctx);
  assert.equal(s.url, "https://www.shopweddingband.com/blogs/c/p");
  assert.equal(s.description, "E");
  assert.equal(s.keywords, "a, b");
  assert.deepEqual(s.image, ["https://www.shopweddingband.com/u/i.jpg"]);
  assert.equal(s.author.name, "Shop Wedding Band");
  assert.equal(s.articleSection, "Cat");
  const l = blogListingSchema({ type: "Blog", name: "Blog", path: "/blog", posts: [post] }, ctx);
  assert.equal(l["@type"], "Blog");
  assert.equal(l.mainEntity.itemListElement[0].url, s.url);
});

test("collection schema accepts an explicit path", () => {
  const c = collectionSchema({ name: "Women Wedding Bands" }, [], ctx, { path: "/women-wedding-bands" });
  assert.equal(c.url, "https://www.shopweddingband.com/women-wedding-bands");
});
