// Pure builders for schema.org JSON-LD (no database, React or request access), so they can be tested alone.
// `ctx` is what src/lib/structuredData.js loads: { origin, storeName, logoUrl, currency, shipping, policy }.

const SCHEMA = "https://schema.org";

const clean = (value) => (typeof value === "string" ? value.trim() : "");

// Drops undefined / null / empty strings / empty arrays so absent data never appears as empty fields.
export function prune(value) {
  if (Array.isArray(value)) {
    const items = value.map(prune).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, prune(item)])
      .filter(([, item]) => item !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  if (value === null || value === undefined || value === "") return undefined;
  return value;
}

export function absoluteUrl(origin, value) {
  const url = clean(value);
  if (!url || url.startsWith("blob:")) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  if (!origin) return undefined;
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

// HTML (a product or category description) -> one short plain-text line.
export function plainText(html, max = 300) {
  const text = clean(String(html || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " "))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[\s,;:.-]+$/, "")}…`;
}

const money = (value) => (Number(value) || 0).toFixed(2);

export function addDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function shippingDetails(ctx, price) {
  const { shipping, policy } = ctx;
  if (!shipping) return undefined;
  const threshold = Number(shipping.freeShippingThreshold) || 0;
  const free = threshold > 0 && Number(price) >= threshold;
  const handlingMax = Math.max(1, Number(shipping.processingTimeDays) || 1);
  return {
    "@type": "OfferShippingDetails",
    shippingRate: { "@type": "MonetaryAmount", value: money(free ? 0 : shipping.flatRateFee), currency: ctx.currency },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: policy.shippingCountry },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: { "@type": "QuantitativeValue", minValue: Math.min(1, handlingMax), maxValue: handlingMax, unitCode: "DAY" },
      transitTime: { "@type": "QuantitativeValue", minValue: policy.transitDays.min, maxValue: policy.transitDays.max, unitCode: "DAY" },
    },
  };
}

function returnPolicy(ctx) {
  const { returns } = ctx.policy;
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: returns.country,
    returnPolicyCategory: `${SCHEMA}/MerchantReturnFiniteReturnWindow`,
    merchantReturnDays: returns.days,
    returnMethod: returns.method,
    returnFees: returns.fees,
  };
}

// The metal a product is made of: the values of its Metal/Color option, else the default variant's.
function materialOf(product) {
  const option = (product.options || []).find((candidate) => /metal|color|colour|material/i.test(candidate?.name || ""));
  const values = (option?.values || []).map(clean).filter(Boolean);
  return values.length ? values.join(", ") : undefined;
}

/**
 * Product + Offer for a storefront product (the shape getStorefrontProductByHandle returns).
 * A product whose variants differ in price gets an AggregateOffer (lowPrice/highPrice/offerCount).
 */
export function productSchema(product, ctx, { reviews, now = new Date() } = {}) {
  const url = `${ctx.origin}/products/${product.handle}`;
  const variants = product.variants || [];
  const prices = variants.length ? variants.map((v) => Number(v.price) || 0) : [Number(product.price) || 0];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const inStock = variants.length ? variants.some((v) => v.available) : true;

  const common = {
    priceCurrency: ctx.currency,
    priceValidUntil: addDays(now, ctx.policy.priceValidDays),
    itemCondition: `${SCHEMA}/NewCondition`,
    availability: `${SCHEMA}/${inStock ? "InStock" : "OutOfStock"}`,
    shippingDetails: shippingDetails(ctx, low),
    hasMerchantReturnPolicy: returnPolicy(ctx),
  };
  const offers =
    high > low
      ? { "@type": "AggregateOffer", url, lowPrice: money(low), highPrice: money(high), offerCount: variants.length, ...common }
      : { "@type": "Offer", url, price: money(low), ...common };

  const rated = reviews && reviews.count > 0 && reviews.average > 0;
  return prune({
    "@context": SCHEMA,
    "@type": "Product",
    "@id": `${url}#product`,
    name: product.title,
    url,
    image: (product.images || []).map((image) => absoluteUrl(ctx.origin, image)).filter(Boolean),
    description: product.seoDescription || plainText(product.description) || product.title,
    sku: product.sku || variants.find((v) => v.sku)?.sku,
    brand: { "@type": "Brand", name: ctx.storeName },
    material: materialOf(product),
    aggregateRating: rated
      ? { "@type": "AggregateRating", ratingValue: (Math.round(reviews.average * 10) / 10).toFixed(1), reviewCount: reviews.count }
      : undefined,
    offers,
  });
}

/** CollectionPage with an ItemList of the products shown (each: { title, handle }). */
export function collectionSchema(category, products, ctx, { path } = {}) {
  const url = `${ctx.origin}${path || `/collections/${category.slug}`}`;
  return prune({
    "@context": SCHEMA,
    "@type": "CollectionPage",
    "@id": `${url}#collection`,
    name: category.name,
    url,
    description: category.seoDescription || plainText(category.description),
    image: absoluteUrl(ctx.origin, category.imageUrl),
    isPartOf: { "@id": `${ctx.origin}/#website` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: products.length,
      itemListElement: products.map((product, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: `${ctx.origin}/products/${product.handle}`,
        name: product.title,
      })),
    },
  });
}

/** BlogPosting for a published post (the shape getPublishedBlogPost returns). */
export function blogPostingSchema(post, ctx) {
  const url = `${ctx.origin}/blogs/${post.categorySlug}/${post.slug}`;
  const image = absoluteUrl(ctx.origin, post.featuredImageUrl);
  return prune({
    "@context": SCHEMA,
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    headline: clean(post.title).slice(0, 110),
    description: post.seoDescription || post.excerpt || plainText(post.contentHtml, 200),
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    image: image ? [image] : undefined,
    datePublished: post.publishedOn,
    dateModified: post.updatedAt || post.publishedOn,
    author: post.author ? { "@type": "Person", name: post.author } : { "@type": "Organization", name: ctx.storeName },
    publisher: { "@type": "Organization", "@id": `${ctx.origin}/#organization`, name: ctx.storeName },
    articleSection: post.category,
    keywords: (post.tags || []).join(", "),
    isPartOf: { "@id": `${ctx.origin}/#website` },
  });
}

/**
 * The blog index (type "Blog") or one category of it (type "CollectionPage"): the posts on the
 * page as an ItemList. `posts` are the cards from listPublishedBlogPosts.
 */
export function blogListingSchema({ type, name, path, description, posts }, ctx) {
  const url = `${ctx.origin}${path}`;
  return prune({
    "@context": SCHEMA,
    "@type": type,
    "@id": `${url}#${type === "Blog" ? "blog" : "collection"}`,
    name,
    url,
    description,
    isPartOf: { "@id": `${ctx.origin}/#website` },
    publisher: { "@id": `${ctx.origin}/#organization` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: posts.length,
      itemListElement: posts.map((post, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: `${ctx.origin}/blogs/${post.categorySlug}/${post.slug}`,
        name: post.title,
      })),
    },
  });
}

/** WebPage for a CMS page ({ title, slug, seoDescription, updatedAt }). */
export function webPageSchema(page, ctx) {
  const url = `${ctx.origin}/${page.slug}`;
  return prune({
    "@context": SCHEMA,
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    name: page.title,
    url,
    description: page.seoDescription,
    dateModified: page.updatedAt,
    isPartOf: { "@id": `${ctx.origin}/#website` },
  });
}

/** Organization + WebSite for the home page, in one @graph. `ids` are referenced by every other page. */
export function siteSchema(ctx, { description } = {}) {
  const org = ctx.policy.organization;
  const sameAs = ctx.sameAs?.length ? ctx.sameAs : org.fallback.sameAs;
  const email = ctx.contact?.email || org.fallback.email;
  const phone = ctx.contact?.phone || org.fallback.phone;
  return prune({
    "@context": SCHEMA,
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${ctx.origin}/#organization`,
        name: ctx.storeName,
        url: ctx.origin,
        alternateName: org.alternateName,
        logo: absoluteUrl(ctx.origin, ctx.logoUrl || org.fallback.logoUrl),
        foundingDate: org.foundingDate,
        parentOrganization: { "@type": "Organization", ...org.parentOrganization },
        sameAs,
        contactPoint: { "@type": "ContactPoint", contactType: "customer service", telephone: phone, email },
      },
      {
        "@type": "WebSite",
        "@id": `${ctx.origin}/#website`,
        url: ctx.origin,
        name: ctx.storeName,
        description,
        publisher: { "@id": `${ctx.origin}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${ctx.origin}/search?q={search_term_string}` },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  });
}

/** BreadcrumbList from [{ label, href? }] (the last item may have no href). Needs at least two items. */
export function breadcrumbSchema(items, ctx, currentPath) {
  const list = (items || []).filter((item) => item?.label);
  if (list.length < 2) return undefined;
  return prune({
    "@context": SCHEMA,
    "@type": "BreadcrumbList",
    itemListElement: list.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      item: item.href ? `${ctx.origin}${item.href}` : currentPath ? `${ctx.origin}${currentPath}` : undefined,
    })),
  });
}

/** JSON for a <script type="application/ld+json">: `<` is escaped so page data can never close the tag. */
export function serializeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
