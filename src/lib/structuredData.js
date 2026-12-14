import { getSiteOrigin } from "@/lib/siteUrl";
import { getGeneralSettings } from "@/lib/generalSettings";
import { getCurrencyTaxSettings } from "@/lib/currencyTaxSettings";
import { getShippingSettings } from "@/lib/shippingSettings";
import { getSocialMediaSettings } from "@/lib/socialMediaSettings";
import { STRUCTURED_DATA_POLICY } from "@/config/structured-data.config";

// Everything the JSON-LD builders (src/lib/shared/structuredData.js) need, read live from Settings.
// Each lookup is optional: a missing settings table or row falls back to a sensible default, so
// a page never fails because of its structured data. Returns null when the store's public
// address is unknown (JSON-LD needs absolute URLs), and callers then emit nothing.
export async function loadSchemaContext() {
  const origin = await getSiteOrigin();
  if (!origin) return null;

  const [general, currency, shipping, social] = await Promise.all([
    getGeneralSettings().catch(() => null),
    getCurrencyTaxSettings().catch(() => null),
    getShippingSettings().catch(() => null),
    getSocialMediaSettings().catch(() => null),
  ]);

  return {
    origin,
    storeName: general?.storeName || "Shop Wedding Band",
    logoUrl: general?.logoUrl || "",
    contact: { email: general?.storeEmail || "", phone: general?.phone || "" },
    sameAs: social ? [social.facebookUrl, social.twitterUrl, social.instagramUrl, social.pinterestUrl, social.tiktokUrl, social.youtubeUrl].filter(Boolean) : [],
    currency: currency?.currency || "USD",
    shipping,
    policy: STRUCTURED_DATA_POLICY,
  };
}
