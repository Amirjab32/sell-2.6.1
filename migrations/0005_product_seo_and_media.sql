-- Phase 2 Schema: Product SEO fields, Digikala sync timestamp, and modular WebP product_images storage

ALTER TABLE products ADD COLUMN seo_title TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN seo_description TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN image_alt TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN digikala_synced_at TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/webp',
  data_base64 TEXT NOT NULL,
  alt_text TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON product_images(product_id, sort_order ASC, created_at ASC);
