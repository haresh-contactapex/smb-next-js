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
  // priceValidUntil is rolling: today plus this many days.
  priceValidDays: 365,
};
