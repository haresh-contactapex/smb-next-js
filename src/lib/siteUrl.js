import { headers } from "next/headers";

// The public address of the store, for links inside emails (an email is opened far from
// the request that triggered it, so a relative link is useless). SITE_URL (or
// NEXT_PUBLIC_SITE_URL) in .env.local wins; otherwise it is read from the current
// request's host, which is right for pages, route handlers and Stripe's webhook alike.
// Returns "" when neither is available, and callers then leave links out.
//
// The store's public address is the "www" one (https://www.shopweddingband.com), which is what the
// canonical, Open Graph and schema.org URLs and the sitemap use, so the bare domain is always
// rewritten to it, whether it came from SITE_URL or from the request's host.
function withWww(origin) {
  return origin.replace(/^(https?:\/\/)shopweddingband\.com(?=[:/]|$)/i, "$1www.shopweddingband.com");
}

export async function getSiteOrigin() {
  const configured = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return withWww(configured.replace(/\/+$/, ""));

  try {
    const requestHeaders = await headers();
    const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host");
    if (!host) return "";
    const protocol = requestHeaders.get("x-forwarded-proto") || (/^(localhost|127\.|\[::1\])/.test(host) ? "http" : "https");
    return withWww(`${protocol}://${host}`);
  } catch {
    return "";
  }
}

// Origin for security-sensitive links (password resets). Never derived from the request's
// Host header in production, since an attacker controls that header. Returns "" in
// production when no trusted address is configured; callers must not send the link then.
export function getTrustedOrigin(request) {
  const configured = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");

  if (process.env.NODE_ENV !== "production") return new URL(request.url).origin;
  return "";
}

// Whether the address is reachable from outside this machine. A product photo or a
// link to localhost would be broken in the customer's inbox.
export function isPublicOrigin(origin) {
  return /^https?:\/\//.test(origin) && !/^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(origin);
}
