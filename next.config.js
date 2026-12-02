const { buildRedirects } = require("./redirects.config");

const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  // Sitewide: keep every response (storefront, admin, API) out of search
  // results while the site isn't ready to be indexed. See also src/app/robots.js.
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // src/lib/utilityCss.js runs Tailwind at request time for CMS/blog HTML; keep it out of the server bundle.
  serverExternalPackages: ["tailwindcss", "postcss"],
  async redirects() {
    return buildRedirects();
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

module.exports = nextConfig;
