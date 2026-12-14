import localFont from "next/font/local";
import "./globals.css";
import ThemeInitScript from "@/components/admin-panel/ThemeInitScript";
import { GeneralSettingsProvider } from "@/components/providers/GeneralSettingsProvider";
import { getGeneralSettings } from "@/lib/generalSettings";
import { getCurrencyTaxSettings } from "@/lib/currencyTaxSettings";
import { getProductsSettings } from "@/lib/productsSettings";
import { getSecuritySettings } from "@/lib/securitySettings";
import { getIntegrationsSettings } from "@/lib/integrationsSettings";
import { getSiteOrigin } from "@/lib/siteUrl";
import { DEFAULT_SOCIAL_IMAGE } from "@/lib/socialMeta";

// Self-hosted (src/fonts, the Google Fonts "latin" variable file) so `next build` never has to download it:
// the cPanel host's connection to Google Fonts is unreliable and a failed download fails the whole build.
const inter = localFont({
  src: "../fonts/inter-latin.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
});

export const viewport = {
  colorScheme: "light dark",
};

// The DB row may not exist yet (e.g. a fresh environment before the
// general_settings migration/seed has run) — fall back to the static
// defaults rather than letting every page fail to render.
async function loadGeneralSettings() {
  try {
    return await getGeneralSettings();
  } catch {
    return null;
  }
}

// The store-wide currency lives on Settings -> Currency & Tax (not General)
// — same fallback-to-null treatment as loadGeneralSettings() above.
async function loadCurrencyTaxSettings() {
  try {
    return await getCurrencyTaxSettings();
  } catch {
    return null;
  }
}

// The SKU prefix lives on Settings -> Products — same fallback-to-null
// treatment as loadGeneralSettings() above.
async function loadProductsSettings() {
  try {
    return await getProductsSettings();
  } catch {
    return null;
  }
}

// The reCAPTCHA toggle lives on Settings -> Security — same fallback-to-null
// treatment as loadGeneralSettings() above.
async function loadSecuritySettings() {
  try {
    return await getSecuritySettings();
  } catch {
    return null;
  }
}

// The reCAPTCHA site key lives on Settings -> Integrations — same
// fallback-to-null treatment as loadGeneralSettings() above.
async function loadIntegrationsSettings() {
  try {
    return await getIntegrationsSettings();
  } catch {
    return null;
  }
}

// Storefront default; /admin overrides this in src/app/admin/layout.js.
export async function generateMetadata() {
  const settings = await loadGeneralSettings();
  const name = settings?.storeName || "Shop Wedding Band";
  const origin = await getSiteOrigin();
  return {
    // "./" resolves against each page's own path, so every page gets <link rel="canonical"> to its own
    // address (no query string). Needs metadataBase, which is the SITE_URL (or the request host).
    ...(origin ? { metadataBase: new URL(origin), alternates: { canonical: "./" } } : {}),
    title: `${name} | Wedding Bands`,
    description: `Shop wedding, anniversary, classic and eternity bands at ${name}.`,
    // Open Graph for every page: type, site name and the page's own address. A page's title and
    // description are carried into og:title / og:description by Next when they are not set here.
    openGraph: { type: "website", siteName: name, url: "./", locale: "en_US", images: [{ url: DEFAULT_SOCIAL_IMAGE }] },
    twitter: { card: "summary_large_image", images: [DEFAULT_SOCIAL_IMAGE] },
    robots: { index: false, follow: false },
    verification: { google: "00iPwIEmWcnHGd46iAljsUlPRN6Dw2e5rUIiF0geWxY" },
    ...(settings?.faviconUrl ? { icons: { icon: settings.faviconUrl } } : {}),
  };
}

export default async function RootLayout({ children }) {
  const [settings, currencyTaxSettings, productsSettings, securitySettings, integrationsSettings] = await Promise.all([
    loadGeneralSettings(),
    loadCurrencyTaxSettings(),
    loadProductsSettings(),
    loadSecuritySettings(),
    loadIntegrationsSettings(),
  ]);

  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Google Tag Manager / Analytics (GTM-K5FQGQQL) */}
        <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-K5FQGQQL" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag('js', new Date());",
          }}
        />
      </head>
      <body
        className="bg-slate-50 dark:bg-darkbg text-slate-800 dark:text-slate-200 antialiased"
        suppressHydrationWarning
      >
        <ThemeInitScript />
        <GeneralSettingsProvider
          value={{
            storeName: settings?.storeName,
            logoUrl: settings?.logoUrl,
            faviconUrl: settings?.faviconUrl,
            currency: currencyTaxSettings?.currency,
            currencyPosition: currencyTaxSettings?.currencyPosition,
            numberFormat: currencyTaxSettings?.numberFormat,
            skuPrefix: productsSettings?.skuPrefix,
            defaultProductStatus: productsSettings?.defaultStatus,
            defaultWeightUnit: productsSettings?.defaultWeightUnit,
            // Shown/required only when BOTH Security's "Enable reCAPTCHA"
            // toggle AND Integrations' "Google reCAPTCHA" toggle are on —
            // see checkRecaptchaIfEnabled() for the matching server-side rule.
            enableRecaptcha: Boolean(securitySettings?.enableRecaptcha) && Boolean(integrationsSettings?.googleRecaptchaEnabled),
            googleRecaptchaEnabled: integrationsSettings?.googleRecaptchaEnabled,
            googleRecaptchaSiteKey: integrationsSettings?.googleRecaptchaSiteKey,
          }}
        >
          {children}
        </GeneralSettingsProvider>
      </body>
    </html>
  );
}
