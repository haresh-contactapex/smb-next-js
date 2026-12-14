import { getGeneralSettings } from "@/lib/generalSettings";

// The image used in link previews (og:image / twitter:image) when a page has none of its own.
export const DEFAULT_SOCIAL_IMAGE = "/storefront/classic-bands/hero.jpg";

// Open Graph + Twitter card fields shared by every page. A page that sets its own `openGraph` or
// `twitter` replaces the root layout's object, so it spreads this in to keep the site name, address
// and card type, and passes its own image (and type, for an article or a product).
export async function socialMeta({ image, type = "website", extraOpenGraph = {} } = {}) {
  let siteName = "Shop Wedding Band";
  try {
    siteName = (await getGeneralSettings())?.storeName || siteName;
  } catch {}
  const images = [image || DEFAULT_SOCIAL_IMAGE].map((url) => (typeof url === "string" ? { url } : url));
  return {
    openGraph: { type, siteName, url: "./", locale: "en_US", images, ...extraOpenGraph },
    twitter: { card: "summary_large_image", images: images.map((i) => i.url) },
  };
}
