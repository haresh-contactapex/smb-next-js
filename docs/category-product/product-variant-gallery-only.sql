-- Per-variant photo gallery (for example every photo of the 14K Rose Gold version of a ring).
--
-- product_variants.image_url stays the variant's main photo. gallery_urls is the full ordered
-- set the product page shows while that variant (a color/metal) is selected; when it is empty the
-- page keeps showing the product's own media, exactly as before.
--
-- Safe to run more than once, and the app needs it applied before the code that reads
-- gallery_urls is deployed (take a database backup first).
-- Dialect: PostgreSQL

ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS gallery_urls TEXT[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN product_variants.gallery_urls IS 'Ordered photo URLs shown on the product page while this variant is selected. Empty = use the product media.';
