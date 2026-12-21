import test from "node:test";
import assert from "node:assert/strict";
import {
  COLLECTION_IMAGE_PAIRS,
  cushionHeadings,
  pathOf,
  rewriteLinks,
  updateHomeContent,
} from "../scripts/lib/content-updates-2026-12.mjs";

// Home page content as production is expected to hold it before the catch-up script runs.
const before = () => ({
  hero: { buttonHref: "https://www.shopweddingband.com/women-wedding-bands" },
  story: { buttonHref: "/women-wedding-bands" },
  collections: [
    { label: "Wedding Bands", href: "/women-wedding-bands", src: "/a.jpg" },
    { label: "Classic Bands", href: "/collections/classic-bands", src: COLLECTION_IMAGE_PAIRS[0].classic },
    { label: "Eternity Bands", href: "/collections/eternity-bands", src: "/c.jpg" },
    { label: "Anniversary Bands", href: "/collections/anniversary-bands", src: COLLECTION_IMAGE_PAIRS[0].anniversary },
  ],
});

test("pathOf strips the origin, query and trailing slash", () => {
  assert.equal(pathOf("https://www.shopweddingband.com/women-wedding-bands"), "/women-wedding-bands");
  assert.equal(pathOf("/wedding-band/?x=1"), "/wedding-band");
  assert.equal(pathOf("https://www.shopweddingband.com"), "/");
});

test("the home page content is brought up to date", () => {
  const { content, notes } = updateHomeContent(before());
  assert.equal(content.hero.buttonHref, "/wedding-bands");
  assert.equal(content.story.buttonHref, "/about-shop-wedding-band");
  assert.equal(content.collections[0].href, "/all-products");
  assert.equal(content.collections[1].src, COLLECTION_IMAGE_PAIRS[0].anniversary);
  assert.equal(content.collections[3].src, COLLECTION_IMAGE_PAIRS[0].classic);
  assert.equal(content.collections[1].label, "Classic Wedding Bands");
  assert.equal(notes.length, 5);
});

test("running the home page update again changes nothing (the photos are not swapped back)", () => {
  const first = updateHomeContent(before()).content;
  const second = updateHomeContent(first);
  assert.deepEqual(second.content, first);
  assert.deepEqual(second.notes, []);
});

test("the bundled storefront photos are swapped too, and a custom link is left alone", () => {
  const input = before();
  input.collections[1].src = COLLECTION_IMAGE_PAIRS[1].classic;
  input.collections[3].src = COLLECTION_IMAGE_PAIRS[1].anniversary;
  input.story.buttonHref = "/our-custom-page";
  const { content, notes } = updateHomeContent(input);
  assert.equal(content.collections[1].src, COLLECTION_IMAGE_PAIRS[1].anniversary);
  assert.equal(content.story.buttonHref, "/our-custom-page");
  assert.ok(notes.some((line) => line.includes("story.buttonHref left")));
});

test("photos that are not the swapped pair are left alone with a note", () => {
  const input = before();
  input.collections[1].src = "/uploads/other.jpg";
  const { content, notes } = updateHomeContent(input);
  assert.equal(content.collections[1].src, "/uploads/other.jpg");
  assert.ok(notes.some((line) => line.includes("collection photos left alone")));
});

test("link rewrites cover the renamed page and the stray staging address, and only those", () => {
  const html =
    '<a href="/wedding-band">a</a> <a href="https://www.shopweddingband.com/wedding-band">b</a> ' +
    '<a href="/wedding-bands">already</a> <a href="/wedding-band-new/x">other</a> ' +
    '<a href="https://smb-next-js.vercel.app/collections/mens-anniversary-bands">c</a> ' +
    '<a href="https://smb-next-js.vercel.app">d</a> <a href="https://smb-next-js.vercel.app/">e</a>';
  const out = rewriteLinks(html);
  assert.equal(
    out,
    '<a href="/wedding-bands">a</a> <a href="https://www.shopweddingband.com/wedding-bands">b</a> ' +
      '<a href="/wedding-bands">already</a> <a href="/wedding-band-new/x">other</a> ' +
      '<a href="/collections/mens-anniversary-bands">c</a> ' +
      '<a href="/">d</a> <a href="/">e</a>',
  );
  assert.equal(rewriteLinks(out), out);
});

test("cushion headings are renamed once", () => {
  const html = "<th>Round MM Size</th><th>Round Carat Weight</th><th>Round MM Size</th>";
  const out = cushionHeadings(html);
  assert.equal(out, "<th>Cushion MM Size</th><th>Cushion Carat Weight</th><th>Cushion MM Size</th>");
  assert.equal(cushionHeadings(out), out);
});
