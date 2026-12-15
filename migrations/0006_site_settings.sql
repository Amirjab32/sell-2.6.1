-- Site-wide storefront & contact settings stored in app_meta

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

ALTER TABLE app_meta ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
