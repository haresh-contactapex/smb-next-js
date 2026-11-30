import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { buildRedirects } = require("../redirects.config.js");
const { match, compile } = require("next/dist/compiled/path-to-regexp");
const pairs = JSON.parse(readFileSync(new URL("./fixtures/redirection.json", import.meta.url), "utf8"));

/** Minimal model of how Next picks the first matching redirect for a host + path. */
function resolve(host, pathname) {
  for (const rule of buildRedirects()) {
    if (rule.has && !rule.has.every((h) => h.type === "host" && h.value === host)) continue;
    const m = match(rule.source)(pathname);
    if (!m) continue;
    // Next parses an absolute destination into origin + path before filling in params.
    const [, origin = "", path] = rule.destination.match(/^(https?:\/\/[^/]+)?(\/.*)$/);
    return { status: rule.statusCode, location: origin + compile(path, { validate: false })(m.params) };
  }
  return null;
}

test("every row of Redirection.xlsx redirects old URL -> new URL in one 301 hop", () => {
  assert.equal(pairs.length, 218);
  for (const [oldUrl, newUrl] of pairs) {
    const u = new URL(oldUrl);
    const hit = resolve(u.host, u.pathname);
    assert.ok(hit, `no redirect for ${oldUrl}`);
    assert.equal(hit.status, 301);
    // The sheet's new URL is where the redirect must land, except Shopify's "frontpage"
    // collection, which goes to the home page.
    if (oldUrl.endsWith("/collections/frontpage")) assert.equal(hit.location, "https://shopweddingband.com/");
    else assert.equal(hit.location, newUrl, `${oldUrl} -> ${hit.location}`);
  }
});

test("the bare old domain redirects too, and unlisted paths keep their path", () => {
  assert.equal(resolve("shopmyband.com", "/products/x").location, "https://shopweddingband.com/products/x");
  assert.equal(new URL(resolve("www.shopmyband.com", "/").location).href, "https://shopweddingband.com/");
});

test("on the new host only the old /pages/<slug> form redirects", () => {
  assert.equal(resolve("shopweddingband.com", "/pages/contact").location, "/contact");
  assert.equal(resolve("shopweddingband.com", "/contact"), null);
  assert.equal(resolve("shopweddingband.com", "/products/a-ring"), null);
});

test("collection handles keep their slug; only frontpage is redirected", () => {
  assert.equal(resolve("shopweddingband.com", "/collections/mens-wedding-bands"), null);
  assert.equal(resolve("shopweddingband.com", "/collections/frontpage").location, "/");
});
