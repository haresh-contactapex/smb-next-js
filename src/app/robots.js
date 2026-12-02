// Serves /robots.txt. Paired with the sitewide X-Robots-Tag header in
// next.config.js — disallow everything while the site isn't ready to be indexed.
export default function robots() {
  return {
    rules: {
      userAgent: "*",
      disallow: "/",
    },
  };
}
