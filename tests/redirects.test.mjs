import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { buildRedirects, RENAMED_PAGES, RENAMED_COLLECTIONS } = require("../redirects.config.js");
const { match, compile } = require("next/dist/compiled/path-to-regexp");
const pairs = JSON.parse(readFileSync(new URL("./fixtures/redirection.json", import.meta.url), "utf8"));

/** Minimal model of how Next picks the first matching redirect for a host + path (+ headers). */
function resolve(host, pathname, headers = {}) {
  const satisfied = (h) =>
    h.type === "host" ? h.value === host : h.type === "header" && headers[h.key] === h.value;
  for (const rule of buildRedirects()) {
    if (rule.has && !rule.has.every(satisfied)) continue;
    const m = match(rule.source)(pathname);
    if (!m) continue;
    // Next parses an absolute destination into origin + path before filling in params.
    const [, origin = "", path] = rule.destination.match(/^(https?:\/\/[^/]+)?(\/.*)$/);
    return { status: rule.statusCode, location: origin + compile(path, { validate: false })(m.params) };
  }
  return null;
}

const WWW = "https://www.shopweddingband.com";

/** The sheet lists the old page addresses; pages renamed to the meta tag sheet's URL slugs go to the new one. */
function renamed(url) {
  const u = new URL(url);
  const page = u.pathname.replace(/^\//, "");
  const collection = u.pathname.match(/^\/collections\/([^/]+)$/)?.[1];
  if (RENAMED_PAGES[page]) u.pathname = `/${RENAMED_PAGES[page]}`;
  else if (collection && RENAMED_COLLECTIONS[collection]) u.pathname = `/collections/${RENAMED_COLLECTIONS[collection]}`;
  return u.href.replace(/^(https:\/\/[^/]+)\/$/, "$1/");
}

test("every row of Redirection.xlsx redirects old URL -> new URL in one 301 hop", () => {
  assert.equal(pairs.length, 218);
  for (const [oldUrl, sheetUrl] of pairs) {
    const u = new URL(oldUrl);
    const hit = resolve(u.host, u.pathname);
    assert.ok(hit, `no redirect for ${oldUrl}`);
    assert.equal(hit.status, 301);
    // The sheet lists the bare domain; the canonical address is the www host.
    const newUrl = renamed(sheetUrl.replace("https://shopweddingband.com", WWW));
    // Shopify's "frontpage" collection goes to the home page.
    if (oldUrl.endsWith("/collections/frontpage")) assert.equal(hit.location, `${WWW}/`);
    else assert.equal(hit.location, newUrl, `${oldUrl} -> ${hit.location}`);
  }
});

test("the bare old domain redirects too, and unlisted paths keep their path", () => {
  assert.equal(resolve("shopmyband.com", "/products/x").location, `${WWW}/products/x`);
  assert.equal(new URL(resolve("www.shopmyband.com", "/").location).href, `${WWW}/`);
});

test("the bare new domain redirects to www in one hop, keeping the path", () => {
  assert.equal(new URL(resolve("shopweddingband.com", "/").location).href, `${WWW}/`);
  assert.equal(resolve("shopweddingband.com", "/products/a-ring").location, `${WWW}/products/a-ring`);
  assert.equal(resolve("shopweddingband.com", "/pages/contact").location, `${WWW}/contact-us`);
  assert.equal(resolve("shopweddingband.com", "/collections/frontpage").location, `${WWW}/`);
  assert.equal(resolve("shopweddingband.com", "/products/a-ring").status, 301);
});

test("http on the www host redirects to https; https is left alone", () => {
  const http = { "x-forwarded-proto": "http" };
  assert.equal(resolve("www.shopweddingband.com", "/products/a-ring", http).location, `${WWW}/products/a-ring`);
  assert.equal(resolve("www.shopweddingband.com", "/pages/contact", http).location, `${WWW}/contact-us`);
  assert.equal(resolve("www.shopweddingband.com", "/", http).status, 301);
  assert.equal(resolve("www.shopweddingband.com", "/products/a-ring", { "x-forwarded-proto": "https" }), null);
  assert.equal(resolve("www.shopweddingband.com", "/products/a-ring"), null);
});

test("other hosts (localhost, staging) are never sent to production", () => {
  assert.equal(resolve("localhost:3000", "/products/a-ring", { "x-forwarded-proto": "http" }), null);
  assert.equal(resolve("localhost:3000", "/pages/contact").location, "/contact-us");
});

test("on the canonical host only the old /pages/<slug> form redirects", () => {
  const https = { "x-forwarded-proto": "https" };
  assert.equal(resolve("www.shopweddingband.com", "/pages/contact", https).location, "/contact-us");
  assert.equal(resolve("www.shopweddingband.com", "/contact-us", https), null);
  assert.equal(resolve("www.shopweddingband.com", "/products/a-ring", https), null);
});

test("collection handles keep their slug; only frontpage is redirected", () => {
  assert.equal(resolve("localhost:3000", "/collections/mens-wedding-bands"), null);
  assert.equal(resolve("localhost:3000", "/collections/frontpage").location, "/");
});

test("renamed pages and collections redirect from their old address in one hop", () => {
  assert.equal(resolve("localhost:3000", "/contact").location, "/contact-us");
  assert.equal(resolve("localhost:3000", "/los-angeles").location, "/wedding-bands-los-angeles");
  assert.equal(resolve("localhost:3000", "/collections/new-arrivals").location, "/collections/new-arrival-wedding-bands");
  assert.equal(resolve("www.shopmyband.com", "/pages/ring-sizer-tool").location, `${WWW}/online-ring-sizer-tool`);
  // A new address must not itself be redirected (no loop).
  for (const newSlug of Object.values(RENAMED_PAGES)) assert.equal(resolve("localhost:3000", `/${newSlug}`), null, newSlug);
});
