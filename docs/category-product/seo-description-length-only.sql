-- Widens the meta description columns so the app can allow 180 characters (it was 160).
--
-- categories.seo_description and products.seo_description were VARCHAR(160); the app limit is now
-- 180 (MAX_SEO_DESCRIPTION_LENGTH in src/lib/shared/product.js). The columns get VARCHAR(255) so a
-- later small change of the limit does not need another migration; the app enforces 180.
--
-- Safe to run more than once, and it must be applied before the 180-character limit is deployed
-- (take a database backup first). Widening a VARCHAR does not rewrite the table.
-- Dialect: PostgreSQL

ALTER TABLE categories ALTER COLUMN seo_description TYPE VARCHAR(255);
ALTER TABLE products   ALTER COLUMN seo_description TYPE VARCHAR(255);
