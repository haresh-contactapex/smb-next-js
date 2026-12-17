// Store policy facts that schema.org structured data needs but no settings page holds yet.
// Shipping fee, free-shipping threshold, handling time, currency, store name and address all come
// from Settings (see src/lib/structuredData.js); only these remain fixed.
export const STRUCTURED_DATA_POLICY = {
  shippingCountry: "US",
  // Carrier transit time in days, after the order has been handled.
  transitDays: { min: 2, max: 5 },
  returns: {
    country: "US",
    days: 30,
    method: "https://schema.org/ReturnByMail",
    fees: "https://schema.org/FreeReturn",
  },
  // Organization facts with no settings field. The logo, social links and contact details come from
  // Settings; the values under `fallback` are used only while those settings are empty.
  organization: {
    alternateName: "ShopWeddingBand",
    foundingDate: "2001",
    parentOrganization: { name: "MyBridalRing.com", url: "https://www.mybridalring.com" },
    fallback: {
      logoUrl: "/uploads/2026/11/181cf6b6-d81b-48e6-af02-6f6b281cef55.png",
      sameAs: [
        "https://www.facebook.com/shopweddingband/",
        "https://x.com/ShopWeddingBand",
        "https://www.instagram.com/shopweddingband/",
        "https://www.pinterest.com/shopweddingband/",
      ],
      phone: "+1-213-290-9999",
      email: "info@shopweddingband.com",
    },
  },
  // priceValidUntil is rolling: today plus this many days.
  priceValidDays: 365,
};
