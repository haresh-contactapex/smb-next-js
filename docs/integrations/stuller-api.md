# Stuller API integration

Scaffold for pulling catalog data from Stuller's dealer Product API into this store. Not a
persisted-data feature yet (no database table, no admin UI) -- this documents the client and
routes added so the importer can be built on top once real credentials are available.

## Access

Stuller's API is **not self-serve**. There is no public sign-up page or documented pricing.
Request access by contacting Stuller directly (800-877-7777 or your account rep) and asking
specifically for **API access to the Product API (`/v2/products`)** for your dealer account,
referencing `stuller.docs.buildwithfern.com`. Stuller's own docs say they expect you to
"download and stage" product data into your own site rather than proxy their API live, so this
use case is the intended one.

## What's here

- `src/lib/integrations/stuller.js` -- Basic Auth client against `https://api.stuller.com`:
  - `testStullerConnection()`
  - `getStullerProductsByCategory(categoryId, { include, filter })` (`GET /v2/products`)
  - `getStullerProductsBySku(skus, { include })` (`POST /v2/products`)
  - `searchStullerProducts({ categoryIds, filter, advancedFilters, include, pageSize })`
    (`POST /v2/products/virtual`, Stuller's paginated/advanced-filter endpoint)
  - Throws `StullerApiError` (carries `.status`) for missing credentials (`501`), Stuller auth
    failures (`401`/`403`), and rate limiting (`429`).
- `src/app/api/integrations/stuller/test-connection/route.js` -- `POST`, confirms the configured
  credentials authenticate.
- `src/app/api/integrations/stuller/products/route.js` -- `GET ?categoryId=` for a quick manual
  pull, `POST { skus }` or `POST { search }` for the advanced search. Both routes require the
  `products.create` or `products.edit` staff permission.

## Environment variables

Set in `.env.local` (see `.env.example`):

```
STULLER_API_USERNAME=...
STULLER_API_PASSWORD=...
```

## Caveats

- Stuller's published OpenAPI spec documents request shapes but **no response schema** -- the
  exact product fields (price, images, inventory, description) returned by `/v2/products` are
  unconfirmed until tested against real credentials. Treat the client's return values as opaque
  JSON until then, and adjust the mapping into this store's catalog (`src/lib/products.js` /
  `src/lib/categories.js`) once a real response has been inspected.
- The spec appears to be a Postman-exported example workspace (it's mixed with unrelated Postman
  endpoints, and some Stuller operations are explicitly labeled "NOT DONE YET"). Treat it as a
  rough example set, not a finished reference.
- No rate limits or pricing tiers are documented; `StullerApiError` surfaces a `429` from Stuller
  if one is enforced.

## Next steps (once credentials exist)

1. Set `STULLER_API_USERNAME` / `STULLER_API_PASSWORD` in `.env.local` and call
   `POST /api/integrations/stuller/test-connection` to confirm they work.
2. Inspect one real response from `getStullerProductsByCategory` to learn the actual field names.
3. Add a mapping layer (new `src/lib/integrations/stullerImport.js`) that converts a Stuller
   product into this store's product/variant shape, following the existing feature workflow
   (schema doc, `src/lib/` mapper, route, admin UI) once the response shape is known.

## Metal photo galleries and applying Stuller prices to existing products

Each shop variant (the `Color` option = the metal) can carry its own photo set:
`product_variants.gallery_urls TEXT[]` (migration `docs/category-product/product-variant-gallery-only.sql`,
`npm run db:migrate:variant-gallery`; **back up the database first** and run it before deploying the code that
reads the column). `image_url` stays the variant's main photo. The product page shows the selected variant's
gallery; a variant with an empty gallery keeps showing the product media. Saving a product in the admin keeps
each variant's gallery (matched by SKU); CSV import/export use the `variant_gallery_urls` column (`;`-separated).

Pipeline (run on the cPanel host, outside `public_html`, in `~/stuller-sync`):

1. `stuller_variants.php config-<category>.php` writes `data/<category>/products.csv`: one row per Stuller metal
   variant of each listed SKU (matched by series + description without the metal), with every image URL.
2. `scripts/stuller-apply-to-shop.mjs scripts/stuller-map.json` (dry run) then `--apply` sets price, main photo
   and gallery on the existing shop variants whose Color matches a Stuller metal. Price = Stuller price x 1.5,
   +$450 for 18K, +$650 for platinum. 18K White/Yellow/Rose (not sold by Stuller for these styles) = the same color's 14K shop price + $450, with its 14K photos. Other missing metals and all SKUs are left unchanged.
   `stuller-map.json` maps shop handle -> Stuller base SKU (Women's Anniversary only so far).

## Automatic import

`scripts/stuller-auto-import.mjs` is the last step of `stuller-run.sh`. It imports each `data/<category>/products.csv`
that the run rebuilt, like the admin Import page with "Update existing products" ticked: only products in
`stuller-map.json` that already exist in the shop, nothing created or deleted.

- **Off by default:** it is a dry run (reports, then rolls back) until a file named `auto-import.on` exists in
  `~/stuller-sync`. Delete the file to switch it off again.
- A product whose new variant price is more than 4 times higher or lower than the shop's is skipped and reported.
- Every written change is appended (old -> new) to `auto-import-changes.log`; the report goes to `shop-csv.log`.
- Title, price or Stuller photos edited by hand in the admin for these products are overwritten by the next import.
