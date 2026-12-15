-- Seed built-in sample hero banners once when hero_banners table has never been initialized.
-- Tracks completion in app_meta so deleting all banners from the admin panel keeps them deleted across restarts.

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO hero_banners (
  id, title, image_url, target_type, target_value, sort_order, is_active, created_at, updated_at
)
SELECT * FROM (
  SELECT
    'banner-seed-gpu',
    'کارت‌های گرافیک و قطعات اصلی کامپیوتر',
    '/images/banner-gpu.svg',
    'category',
    'قطعات اصلی کامپیوتر',
    0,
    1,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z'
  UNION ALL
  SELECT
    'banner-seed-laptop',
    'لپ‌تاپ‌های گیمینگ و مهندسی',
    '/images/banner-laptop.svg',
    'category',
    'لپ‌تاپ',
    1,
    1,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z'
  UNION ALL
  SELECT
    'banner-seed-monitor',
    'مانیتورهای OLED و گیمینگ',
    '/images/banner-monitor.svg',
    'category',
    'مانیتور',
    2,
    1,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z'
)
WHERE NOT EXISTS (SELECT 1 FROM app_meta WHERE key = 'default_banners_seeded')
  AND NOT EXISTS (SELECT 1 FROM hero_banners);

INSERT OR IGNORE INTO app_meta (key, value) VALUES ('default_banners_seeded', '1');
