# Categories / Products Workflow

Process flows for the **Categories / Products** section of the admin panel
(sidebar submenu: Categories, All Products, Add Product, Import Products;
Add Category is reached from the Categories page). Pairs with
[`category-product-catalog-database-schema.md`](category-product-catalog-database-schema.md),
which defines the tables these flows would read from and write to once a
real backend exists — today every page here runs on static/in-memory data
only, so "Save" never persists across a page reload.

## 1. Navigation

How the four pages connect, starting from the sidebar.

```mermaid
flowchart LR
    SB["Sidebar: Categories / Products"] --> CAT["Categories\n(/categories)"]
    SB --> ALL["All Products\n(/all-products)"]
    SB --> ADDP["Add Product\n(/add-product)"]

    CAT -- "Add Category button" --> ADDC["Add Category\n(/add-category)"]
    ALL -- "Add Product button" --> ADDP
    ADDC -- "Discard / Save" --> CAT
    ADDP -- "Discard / Save" --> ALL
```

The sidebar auto-expands the "Categories / Products" submenu and highlights
the current entry based on the active route (see
`src/components/admin-panel/Sidebar.js`) — it isn't hardcoded per page.

## 2. Add Product

```mermaid
flowchart TD
    Start(["Open /add-product"]) --> Fill["Fill in product details,\nmedia, pricing, inventory,\nshipping, SEO"]
    Fill --> Opt{"Add variant\noptions?"}
    Opt -- "No" --> Save
    Opt -- "Yes" --> AddOpt["Add option (e.g. Color)\nand its values"]
    AddOpt --> Regen["Regenerate variants:\ncartesian product of all\noption values"]
    Regen --> EditVar["Edit per-variant price /\nSKU / qty / weight,\nor bulk-apply to all"]
    EditVar --> MoreOpt{"Change options\nagain?"}
    MoreOpt -- "Yes" --> Regen
    MoreOpt -- "No" --> Save

    Save(["Click Save product"]) --> Valid{"Title\nfilled in?"}
    Valid -- "No" --> Err["Show inline error\n+ toast, focus Title"]
    Err --> Fill
    Valid -- "Yes" --> Assemble["Assemble product JSON\n(assembleProduct)"]
    Assemble --> Modal["Open JSON preview modal\n(Copy / Download)"]

    Discard(["Click Discard"]) --> Confirm{"Confirm\ndiscard?"}
    Confirm -- "No" --> Fill
    Confirm -- "Yes" --> Reset["Reset form to\nempty defaults"]

    Sample(["Click Load sample product"]) --> Loaded["Fill form with\nSAMPLE data"]
```

Key behavior worth calling out:

- **Variant regeneration preserves edits.** When options change, each new
  option-value combination is matched against the previous variant list by
  a stable key (`Color:Black|Size:Small`); a combination that still exists
  keeps its edited price/SKU/quantity, only genuinely new combinations get
  blank defaults (`regenerateVariants` in `helpers.js`).
- **There is no backend call.** "Save product" only builds the same JSON
  shape defined in the database schema doc's `products` /
  `product_variants` tables and shows it for copy/download — wiring this to
  a real API means POSTing that payload and letting the server split it
  across `products`, `product_options`, `product_variants`, `product_media`,
  and the `product_collections` / `product_tags` join tables.

## 3. Add Category

```mermaid
flowchart TD
    Start(["Open /add-category\n(from Categories page)"]) --> Fill["Fill in title, image,\ndescription, SEO,\nparent category, theme"]
    Fill --> Handle["URL handle auto-slugifies\nfrom title until edited directly"]
    Handle --> Save(["Click Save Category"])
    Save --> Valid{"Title\nfilled in?"}
    Valid -- "No" --> Err["Show inline error\n+ toast, focus Title"]
    Err --> Fill
    Valid -- "Yes" --> Toast["Show 'Category saved' toast"]

    Discard(["Click Discard"]) --> Confirm{"Confirm\ndiscard?"}
    Confirm -- "No" --> Fill
    Confirm -- "Yes" --> Reset["Reset form to\nempty defaults"]
```

As with Add Product, saving is a client-side confirmation only — a real
implementation would insert into `categories`, using `parent_id` resolved
from the "Parent Category" select.

## 4. Browse & filter — All Products / Categories

Both listing pages share the same interaction pattern: a client component
owns filter state, derives a filtered (and, for products, paginated) view
from the static dataset, and re-renders the table.

```mermaid
flowchart TD
    Load(["Open listing page"]) --> Show["Show full list +\nsummary stat cards"]
    Show --> Filter["Type in search box /\npick status, category,\nor hidden-only filter"]
    Filter --> Recompute["Recompute filtered list\n(client-side, useMemo)"]
    Recompute --> ResetPage["Reset to page 1\n(All Products only)"]
    ResetPage --> Render["Render table + pagination"]
    Render --> Filter
    Render --> Clear["Click Clear filters"]
    Clear --> Show
```

- **All Products** (`ProductsListing.js`) filters by title/SKU text,
  status, and category, then paginates 8 rows at a time.
- **Categories** (`CategoriesListing.js`) filters by name/slug text and a
  "Hidden only" toggle. Each category's product count is computed live
  from the All Products dataset (`computeCategoryCounts`), and a parent
  category's count is the sum of its descendants' — so the two pages
  always agree on totals without any manual syncing.

## 5. Import Products (CSV)

Unlike the rest of this document, this flow is wired to the real database
today — `/all-products/import` (`src/components/import-products/`) posts a
`.csv` file to `POST /api/products/import`, which is backed by
`src/lib/productImport.js` and `createProduct()` in `src/lib/products.js`.

```mermaid
flowchart TD
    Start(["Open /all-products/import"]) --> Pick["Pick or drop a .csv file\n(client checks extension + 5MB cap)"]
    Pick --> Click(["Click Import products"])
    Click --> Upload["POST multipart file to\n/api/products/import"]
    Upload --> Auth{"Staff session\nvalid?"}
    Auth -- "No" --> Reject401["401 — route checks the\nstaff session itself;\nmiddleware doesn't cover /api"]
    Auth -- "Yes" --> FileCheck{"Extension/MIME\n+ size OK?"}
    FileCheck -- "No" --> Reject400["400 with a specific\nerror message"]
    FileCheck -- "Yes" --> Parse["Parse with PapaParse,\nheader row -> lowercase/underscore\ncolumn names"]
    Parse --> ColCheck{"title, sku, price\ncolumns present?"}
    ColCheck -- "No" --> Reject500["Whole import fails —\nmissing required column(s)"]
    ColCheck -- "Yes" --> Loop["For each data row:\nvalidate + map to the same\npayload shape as assembleProduct(),\nthen call createProduct()"]
    Loop --> RowOK{"Row valid &\nhandle unique?"}
    RowOK -- "Yes" --> Created["Row counted in created"]
    RowOK -- "No" --> Failed["Row added to failed[]\nwith its error — rest of\nthe file keeps processing"]
    Created --> More{"More rows?"}
    Failed --> More
    More -- "Yes" --> Loop
    More -- "No" --> Summary["Return { created, failed }\nin the JSON envelope"]
    Summary --> Show["Show summary card:\ncreated count, failed table,\ndownloadable error report"]
```

Key behavior worth calling out:

- **Each product reuses `createProduct()` as-is** — the same
  handle-uniqueness check, category-path upsert, and tag/collection upsert
  that Add Product uses.
- **One bad product never aborts the file.** Validation errors (missing
  required field, non-numeric price, invalid status/weight unit) and DB
  errors (duplicate handle) are both caught per product and reported in
  `failed[]`, so a 500-row file with 3 bad products still creates the rest.
- **Update existing products** (off by default; needs `products.edit` as well as
  `products.import`): the form sends `updateExisting=true`, and a product whose
  `handle` is already in the shop is updated by `src/lib/productImportUpdate.js`
  instead of failing as a duplicate. Written: title, variant price,
  compare-at price (an empty cell clears it), variant photo and gallery, the
  product price (lowest variant price) and the product photos (`image_url`, in
  that order; an empty cell keeps them). Variants are matched by `variant_sku`;
  none is added or removed, and stock, description, categories, tags, SEO,
  status and URL are left alone. A product with no `handle` cell
  is never treated as existing. The summary adds `updated`, `unchanged` and
  `warnings`.
- **Required columns**: `title`, `sku`, `price`. Optional columns cover the
  same fields as the Add Product form — see `src/components/import-products/helpers.js`
  for the exact list and `src/lib/productImport.js` for validation rules.
  Multi-value cells (`tags`, `collections`, `image_url`) are
  semicolon-separated; `category` uses the same `"Parent > Child"` path
  syntax as the rest of this section.
- **Category-wise import**: the import form's optional "Assign to category"
  dropdown (populated from `GET /api/categories`) sends `categoryId` as an
  extra form field. The route resolves it to a `"Parent > Child"` path and
  passes it to `importProductsFromCsv(csvText, { categoryPath })`, which adds
  that path to every product's `categories[]` alongside whatever the row's
  own `category` column already specified (not instead of it) — it becomes
  the primary category (`categoryIds[0]`) since `categoryPathsFromPayload()`
  puts it first.
- **Variable products (with options/variants) are one row per variant.**
  `groupRowsByProduct()` groups every row that shares a non-empty `handle`
  into a single product; `buildOptionsAndVariants()` then reads each row's
  `option1_name`/`option1_value` (through `option3_name`/`option3_value`)
  plus `variant_sku`, `variant_price`, `variant_compare_at_price`,
  `variant_inventory_quantity`, `variant_weight`/`variant_weight_unit`, and
  `variant_image_url` into that product's `options[]`/`variants[]` — the
  same shape `regenerateVariants()` produces for the Add Product form. Only
  the group's first row needs the product-level columns (title, sku, price,
  description, ...); a row with no `handle` at all is still treated as its
  own simple, single-SKU product, so existing simple-product CSVs keep
  working unchanged. The Import Products page offers a matching "Variable
  product sample" download alongside the simple one.
  An option whose values are all numbers (optionally with "mm", e.g. ring
  sizes and widths) is saved smallest first, whatever order the rows are in;
  other options keep the order their values first appear in the file.

## 6. Export Products (CSV)

The **Export** button on `/admin/all-products` opens the Export Products page
(`/admin/all-products/export`, `src/components/export-products/`), which calls
`GET /api/products/export`, backed by `src/lib/productExport.js`. It reads
every product with `listProducts()` + `getProductById()` and writes the same
column set `productImport.js` reads (simple products as one row, variable
products as one row per variant, grouped by `handle`) — so an exported file
can be re-imported unchanged, and it doubles as a full backup of the
catalog.

**Category-wise export**: the export page lists "All products" plus the
category tree (populated from `GET /api/categories`, searchable, with product
counts) and an export summary card; the ticked categories (none = all products) are sent as repeated
`categoryId` query params (UUIDs, max 200). The page needs `products.export` (see
`src/lib/routePermissions.js`). The route resolves each with `getCategoryById()` (404 if unknown) and
passes the ids to `exportProductsToCsv(categoryIds)` → `listProducts(categoryIds)`,
which restricts the listing to those categories and their descendants (a product in several is listed once) (primary
`category_id` or `product_categories` membership, via the same recursive
rollup `listCategories()` uses for its `product_count`). Leaving "All products"
selected exports the whole catalog as before; a filtered export's
filename gets a `-<category-slug>` suffix (`-<n>-categories` for several) and a
`-YYYY-MM-DD-HHmmss` timestamp (the export page stamps it with the browser's
local time via `exportTimestamp()`), e.g. `products-export-rings-2026-12-02-153045.csv`.

`listProducts()` itself orders by `p.created_at DESC`, which is category-agnostic
and interleaves categories whenever products from different ones were created
around the same time — unhelpful for a "category-wise" file, where a reader
expects every product of one category together. `listExportProductIds()`
(`src/lib/productExport.js`) re-sorts the ids by the product's (primary)
`category` name — a stable sort, so products that share a category keep their
`created_at` order within their own group — before anything batches over
them; `listProducts()`'s own `ORDER BY` is left alone since the main products
table (`src/app/admin/all-products/page.js`) and the search API
(`src/app/api/products/route.js`) still want plain `created_at DESC`.

**Progress bar**: the export page doesn't download one big response. It calls
`GET /api/products/export?list=1[&categoryId=...]` for the product ids, then
`POST /api/products/export` with `{ ids }` (max 100, UUIDs only) in batches of
25 — each returns `{ rows, attributeCount }` from `exportProductRows()` — and
assembles the CSV in the browser with the pure `buildProductsCsv()` in
`src/lib/shared/productExportCsv.js` (the same column layout the server's
`exportProductsToCsv()` uses), updating a percentage bar after each batch.
Cancel stops after the current batch. The plain `GET` (no `list`) still
returns the whole `{ csv, filename, productCount }` for other callers.

Product attributes (the free-form Label/Value pairs in `product_attributes`)
are written as `attribute1_label`, `attribute1_value`, `attribute2_label`, ...
columns appended after the fixed ones, on a product's first row only. The
export sizes them to the product with the most attributes (never fewer than
one pair), and `buildAttributes()` in `productImport.js` reads any
`attributeN_label`/`attributeN_value` pair present in the header, so there is
no fixed limit on import.

## 7. Change status from the list (Active / Draft)

On `/admin/all-products`, staff with `products.edit` get a status dropdown on every
row, and a **Set Active** / **Set Draft** pair in the bar that appears once rows
are selected (select-all-matching reaches rows on other pages). Both send
`PATCH /api/products` with `{ ids: [uuid, ...], status: "ACTIVE" | "DRAFT" }`
(a single row is a list of one), backed by `setProductsStatus()` in
`src/lib/productSave.js`. It changes only `status` and `updated_at`, in one
statement.

- Making many products Active or Draft asks for confirmation first; a single
  row changes at once.
- **A product with no price cannot go Active** (the edit form enforces the same
  rule). It stays as it was and the response reports it in `skipped`; the list
  shows "N skipped: no price yet".
- Products already in the target status are left alone and not counted.
- Archived cannot be set here (the edit form does not offer it either; it comes
  in through CSV import), but an Archived product can be moved to Active or
  Draft from its dropdown.

## Data lifecycle today vs. with a backend

| Step | Today (this app) | With the schema in `category-product-catalog-database-schema.md` |
| ---- | ------------------ | ----------------------------------------------------------------------- |
| Load listing | Read a static array from `src/data/*.js` | `SELECT` from `products` / `categories` with joins for category name, tags, collections |
| Filter/search | In-memory `Array.filter` in the browser | `WHERE` clauses (or a search index) pushed to the server, paginated with `LIMIT`/`OFFSET` |
| Save product/category | Build a JSON object, show it in a modal | `INSERT`/`UPDATE` `products` (+ child tables for options/variants/media/collections/tags) or `categories` in a transaction |
| Discard | Reset local React state | No-op — nothing was written yet |
