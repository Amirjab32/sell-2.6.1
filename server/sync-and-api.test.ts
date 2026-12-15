import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { handleApiRequest } from './api';
import { constantTimeEqual, verifySyncAuth } from './auth';
import { LocalD1Database } from './d1-local';
import { extractDkpId, fetchAndEnrichFromDigikala, fetchDigikalaProductFromEdge } from './digikala';
import { createCheckoutOrder, handleZarinpalCallback } from './orders';
import {
  handleSeoRequest,
  isAdminRoutePath,
  isPrivateNoIndexPath,
  isSeoManagedPath,
} from './seo';
import workerHandler from '../worker/index';

const MIGRATION_PATH = path.resolve(process.cwd(), 'migrations/0001_init.sql');

function createTestDb(): LocalD1Database {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  return db;
}

test('constantTimeEqual compares strings accurately', () => {
  assert.equal(constantTimeEqual('secret-token-123', 'secret-token-123'), true);
  assert.equal(constantTimeEqual('secret-token-123', 'secret-token-124'), false);
  assert.equal(constantTimeEqual('short', 'much-longer-token'), false);
});

test('verifySyncAuth returns 503 when unset, 401 when invalid, and passes for valid headers', () => {
  const unset = verifySyncAuth(new Headers(), undefined);
  assert.equal(unset.authorized, false);
  if (!unset.authorized) assert.equal(unset.status, 503);

  const missing = verifySyncAuth(new Headers(), 'my-secret');
  assert.equal(missing.authorized, false);
  if (!missing.authorized) assert.equal(missing.status, 401);

  const wrong = verifySyncAuth(new Headers({ Authorization: 'Bearer nope' }), 'my-secret');
  assert.equal(wrong.authorized, false);
  if (!wrong.authorized) assert.equal(wrong.status, 401);

  const bearerOk = verifySyncAuth(new Headers({ Authorization: 'Bearer my-secret' }), 'my-secret');
  assert.equal(bearerOk.authorized, true);

  const headerOk = verifySyncAuth(new Headers({ 'X-Admin-Sync-Token': 'my-secret' }), 'my-secret');
  assert.equal(headerOk.authorized, true);
});

test('Public APIs never leak server-only columns and hide is_visible=0 items', async () => {
  const db = createTestDb();
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, image_url, gallery_images_json, specs_json,
        description, price_toman, stock_status, warranty, is_featured, is_visible,
        updated_at, created_at, source_url, reference_price_toman, margin_percent, manual_price_lock
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'p1',
      'rtx-4070-super',
      'کارت گرافیک RTX 4070 Super',
      'ASUS',
      'قطعات اصلی کامپیوتر',
      '/images/gpu-card.svg',
      '[]',
      '[{"label":"VRAM","value":"12GB"}]',
      'توضیح محصول',
      52000000,
      'in_stock',
      '۳۶ ماه گارانتی',
      1,
      1,
      now,
      now,
      'https://secret-source.internal/p1',
      48000000,
      8.3,
      0
    )
    .run();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('p-hidden', 'hidden-item', 'کالای مخفی', 'MSI', 'مانیتور', 10000000, 'in_stock', 0, now, now)
    .run();

  const catalogRes = await handleApiRequest(new Request('http://localhost/api/catalog'), db, {});
  assert.equal(catalogRes.status, 200);
  const catalogJson = (await catalogRes.json()) as { items: Array<Record<string, unknown>> };
  assert.equal(catalogJson.items.length, 1);

  const item = catalogJson.items[0];
  assert.equal(item.id, 'p1');
  assert.equal('source_url' in item, false);
  assert.equal('reference_price_toman' in item, false);
  assert.equal('margin_percent' in item, false);
  assert.equal('manual_price_lock' in item, false);

  const hiddenDetailRes = await handleApiRequest(
    new Request('http://localhost/api/products/hidden-item'),
    db,
    {}
  );
  assert.equal(hiddenDetailRes.status, 404);

  const visibleDetailRes = await handleApiRequest(
    new Request('http://localhost/api/products/rtx-4070-super'),
    db,
    {}
  );
  assert.equal(visibleDetailRes.status, 200);
  const detailJson = (await visibleDetailRes.json()) as { item: Record<string, unknown> };
  assert.equal('source_url' in detailJson.item, false);
  assert.equal('reference_price_toman' in detailJson.item, false);
});

test('Sync endpoint enforces Golden Rule, manual_price_lock, secret stripping, and replace mode', async () => {
  const db = createTestDb();
  const env = { ADMIN_SYNC_TOKEN: 'super-secret-sync-token' };

  // Unauthorized check must return 401 before doing anything
  const unauthRes = await handleApiRequest(
    new Request('http://localhost/api/sync/import-from-source', { method: 'POST' }),
    db,
    env
  );
  assert.equal(unauthRes.status, 401);

  // Initial sync with confidential Site 1 fields that must NOT be stored
  const initialSyncReq = new Request('http://localhost/api/sync/import-from-source', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Sync-Token': 'super-secret-sync-token',
    },
    body: JSON.stringify({
      items: [
        {
          id: 'item-1',
          name: 'مانیتور ASUS ROG Swift',
          category: 'مانیتور',
          brand: 'ASUS',
          slug: 'asus-rog-swift',
          sourceUrl: 'https://site1.internal/1',
          currentPriceToman: 40000000,
          marginPercent: 5,
          customerQuoteToman: 42000000,
          stockStatus: 'in_stock',
          warranty: '۲۴ ماه',
          shopCostToman: 35000000,
          notes: 'حاشیه سود سری',
          barcodes: ['123456'],
          lastPriceToman: 39000000,
          histories: [{ price: 39000000 }],
        },
        {
          id: 'item-2',
          name: 'کیبورد مکانیکال',
          category: 'تجهیزات گیمینگ',
          currentPriceToman: 5000000,
        },
      ],
    }),
  });

  const firstRes = await handleApiRequest(initialSyncReq, db, env);
  assert.equal(firstRes.status, 200);
  const firstReport = (await firstRes.json()) as { upsertedCount: number };
  assert.equal(firstReport.upsertedCount, 2);

  // Simulate storefront enrichment + manual_price_lock = 1 on item-1
  await db
    .prepare(
      `UPDATE products SET
        slug = 'custom-enriched-slug',
        brand = 'ASUS ROG',
        description = 'توضیحات تکمیلی ویترین',
        specs_json = '[{"label":"پنل","value":"OLED"}]',
        is_featured = 1,
        manual_price_lock = 1,
        price_toman = 43500000
      WHERE id = 'item-1'`
    )
    .run();

  // Second sync in replace mode: item-1 price updates in Site 1, item-2 is omitted -> deleted
  const secondSyncReq = new Request('http://localhost/api/sync/import-from-source', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer super-secret-sync-token',
    },
    body: JSON.stringify({
      mode: 'replace',
      items: [
        {
          id: 'item-1',
          name: 'مانیتور ASUS ROG Swift جدید',
          category: 'مانیتور',
          brand: 'OVERRIDE_SHOULD_IGNORE',
          slug: 'override-slug-should-ignore',
          description: 'override desc should ignore',
          sourceUrl: 'https://site1.internal/1-updated',
          currentPriceToman: 45000000,
          marginPercent: 7.5,
          customerQuoteToman: 48000000,
          stockStatus: 'call',
        },
      ],
    }),
  });

  const secondRes = await handleApiRequest(secondSyncReq, db, env);
  assert.equal(secondRes.status, 200);
  const secondReport = (await secondRes.json()) as { upsertedCount: number; deletedCount: number };
  assert.equal(secondReport.upsertedCount, 1);
  assert.equal(secondReport.deletedCount, 1);

  // Verify Golden Rule & manual_price_lock in DB directly
  const row = await db
    .prepare('SELECT * FROM products WHERE id = ?')
    .bind('item-1')
    .first<Record<string, unknown>>();
  assert.ok(row);
  assert.equal(row.name, 'مانیتور ASUS ROG Swift جدید');
  assert.equal(row.slug, 'custom-enriched-slug');
  assert.equal(row.brand, 'ASUS ROG');
  assert.equal(row.description, 'توضیحات تکمیلی ویترین');
  assert.equal(row.is_featured, 1);
  assert.equal(row.manual_price_lock, 1);
  // Locked price_toman stayed 43500000 while reference_price_toman updated to 45000000
  assert.equal(row.price_toman, 43500000);
  assert.equal(row.reference_price_toman, 45000000);
  assert.equal(row.margin_percent, 7.5);
  assert.equal(row.stock_status, 'call');

  const deletedRow = await db.prepare('SELECT * FROM products WHERE id = ?').bind('item-2').first();
  assert.equal(deletedRow, null);

  // Check health reflects updated counts & lastSyncedAt
  const healthRes = await handleApiRequest(new Request('http://localhost/api/health'), db, env);
  const health = (await healthRes.json()) as { ok: boolean; lastSyncedAt: string | null };
  assert.equal(health.ok, true);
  assert.ok(health.lastSyncedAt);
});

test('Hero banner endpoints enforce admin auth, support image uploads, and serve public active slides', async () => {
  const db = createTestDb();
  const env = { ADMIN_SYNC_TOKEN: 'banner-admin-secret' };

  // Buyers / unauthenticated requests must be rejected on all admin banner endpoints
  const unauthGet = await handleApiRequest(new Request('http://localhost/api/admin/banners'), db, env);
  assert.equal(unauthGet.status, 401);

  const unauthPost = await handleApiRequest(
    new Request('http://localhost/api/admin/banners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: '/images/banner-gpu.svg' }),
    }),
    db,
    env
  );
  assert.equal(unauthPost.status, 401);

  // Admin creates an active uploaded data-URI banner linked to a category tab
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const createRes = await handleApiRequest(
    new Request('http://localhost/api/admin/banners', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'banner-admin-secret',
      },
      body: JSON.stringify({
        title: 'بنر کارت گرافیک',
        image_url: `data:image/png;base64,${tinyPngBase64}`,
        target_type: 'category',
        target_value: 'قطعات اصلی کامپیوتر',
        is_active: true,
      }),
    }),
    db,
    env
  );
  assert.equal(createRes.status, 201);
  const createdJson = (await createRes.json()) as { item: { id: string; image_url: string } };
  assert.ok(createdJson.item.id);
  assert.ok(createdJson.item.image_url.startsWith('/api/banners/image/'));

  // Admin creates an inactive banner (must stay hidden from public /api/banners)
  const inactiveRes = await handleApiRequest(
    new Request('http://localhost/api/admin/banners', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer banner-admin-secret',
      },
      body: JSON.stringify({
        title: 'بنر پیش‌نویس مخفی',
        image_url: '/images/banner-laptop.svg',
        target_type: 'category',
        target_value: 'لپ‌تاپ',
        is_active: false,
      }),
    }),
    db,
    env
  );
  assert.equal(inactiveRes.status, 201);

  // Public /api/banners returns only active slides along with totalCount
  const publicRes = await handleApiRequest(new Request('http://localhost/api/banners'), db, env);
  assert.equal(publicRes.status, 200);
  const publicJson = (await publicRes.json()) as {
    items: Array<{ id: string; image_url: string; target_type: string; target_value: string }>;
    totalCount: number;
  };
  assert.equal(publicJson.items.length, 1);
  assert.equal(publicJson.totalCount, 2);
  assert.equal(publicJson.items[0].target_type, 'category');
  assert.equal(publicJson.items[0].target_value, 'قطعات اصلی کامپیوتر');

  // Public image binary endpoint returns PNG bytes
  const imgRes = await handleApiRequest(
    new Request(`http://localhost${publicJson.items[0].image_url}`),
    db,
    env
  );
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get('Content-Type'), 'image/png');
  const buf = new Uint8Array(await imgRes.arrayBuffer());
  assert.ok(buf.length > 10);

  // Admin lists both banners (active + inactive)
  const adminListRes = await handleApiRequest(
    new Request('http://localhost/api/admin/banners', {
      headers: { 'X-Admin-Sync-Token': 'banner-admin-secret' },
    }),
    db,
    env
  );
  assert.equal(adminListRes.status, 200);
  const adminList = (await adminListRes.json()) as { items: Array<{ id: string }> };
  assert.equal(adminList.items.length, 2);

  // Admin deletes first banner (remaining banner is inactive, so items=0 while totalCount=1)
  const delRes = await handleApiRequest(
    new Request(`http://localhost/api/admin/banners/${encodeURIComponent(createdJson.item.id)}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Sync-Token': 'banner-admin-secret' },
    }),
    db,
    env
  );
  assert.equal(delRes.status, 200);

  const afterDelPublic = await handleApiRequest(new Request('http://localhost/api/banners'), db, env);
  const afterDelJson = (await afterDelPublic.json()) as { items: unknown[]; totalCount: number };
  assert.equal(afterDelJson.items.length, 0);
  assert.equal(afterDelJson.totalCount, 1);
});

test('Migration 0004 seeds 3 default hero banners once and keeps deleted banners deleted', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0002_hero_banners.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0004_default_banners.sql'));

  const firstRes = await handleApiRequest(new Request('http://localhost/api/banners'), db, {});
  assert.equal(firstRes.status, 200);
  const firstJson = (await firstRes.json()) as {
    items: Array<{ id: string }>;
    totalCount: number;
    seeded: boolean;
  };
  assert.equal(firstJson.items.length, 3);
  assert.equal(firstJson.totalCount, 3);
  assert.equal(firstJson.seeded, true);

  // Re-applying migration when rows exist must not duplicate or overwrite
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0004_default_banners.sql'));
  const secondRes = await handleApiRequest(new Request('http://localhost/api/banners'), db, {});
  const secondJson = (await secondRes.json()) as { items: Array<{ id: string }>; totalCount: number };
  assert.equal(secondJson.items.length, 3);

  // Admin deletes all 3 default banners
  const env = { ADMIN_SYNC_TOKEN: 'banner-admin-secret' };
  for (const banner of firstJson.items) {
    const delRes = await handleApiRequest(
      new Request(`http://localhost/api/admin/banners/${encodeURIComponent(banner.id)}`, {
        method: 'DELETE',
        headers: { 'X-Admin-Sync-Token': 'banner-admin-secret' },
      }),
      db,
      env
    );
    assert.equal(delRes.status, 200);
  }

  // Re-applying migration 0004 must NOT resurrect deleted banners
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0004_default_banners.sql'));
  const afterDeleteRes = await handleApiRequest(new Request('http://localhost/api/banners'), db, {});
  const afterDeleteJson = (await afterDeleteRes.json()) as {
    items: unknown[];
    totalCount: number;
    seeded: boolean;
  };
  assert.equal(afterDeleteJson.items.length, 0);
  assert.equal(afterDeleteJson.totalCount, 0);
  assert.equal(afterDeleteJson.seeded, true);
});

test('First-login admin password setup stores salted PBKDF2 hash, enforces brute-force lockout, and protects sessions', async () => {
  const db = createTestDb();

  // Initially no password is configured
  const statusBefore = await handleApiRequest(
    new Request('http://localhost/api/admin/auth-status'),
    db,
    {}
  );
  assert.equal(statusBefore.status, 200);
  assert.deepEqual(await statusBefore.json(), { configured: false });

  // Reject short passwords
  const shortRes = await handleApiRequest(
    new Request('http://localhost/api/admin/setup-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: '123' }),
    }),
    db,
    {}
  );
  assert.equal(shortRes.status, 400);

  // First-login setup succeeds and returns a session token
  const setupRes = await handleApiRequest(
    new Request('http://localhost/api/admin/setup-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'MyStrongAdmin#2026' }),
    }),
    db,
    {}
  );
  assert.equal(setupRes.status, 201);
  const setupJson = (await setupRes.json()) as { sessionToken: string };
  assert.ok(setupJson.sessionToken.length >= 32);

  // Verify DB never stores plaintext password
  const credRow = await db
    .prepare('SELECT password_hash, salt, iterations FROM admin_credentials WHERE id = ?')
    .bind('primary')
    .first<{ password_hash: string; salt: string; iterations: number }>();
  assert.ok(credRow);
  assert.notEqual(credRow.password_hash, 'MyStrongAdmin#2026');
  assert.equal(credRow.password_hash.length, 64);
  assert.equal(credRow.salt.length, 32);
  assert.equal(credRow.iterations, 100000);

  // Subsequent setup attempts must be blocked with 409 Conflict
  const secondSetup = await handleApiRequest(
    new Request('http://localhost/api/admin/setup-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AttackerPassword123' }),
    }),
    db,
    {}
  );
  assert.equal(secondSetup.status, 409);

  // Session token grants access to admin endpoints
  const authedRes = await handleApiRequest(
    new Request('http://localhost/api/admin/banners', {
      headers: { 'X-Admin-Session': setupJson.sessionToken },
    }),
    db,
    {}
  );
  assert.equal(authedRes.status, 200);

  // Logout revokes the session token immediately
  const logoutRes = await handleApiRequest(
    new Request('http://localhost/api/admin/logout', {
      method: 'POST',
      headers: { 'X-Admin-Session': setupJson.sessionToken },
    }),
    db,
    {}
  );
  assert.equal(logoutRes.status, 200);

  const afterLogoutRes = await handleApiRequest(
    new Request('http://localhost/api/admin/banners', {
      headers: { 'X-Admin-Session': setupJson.sessionToken },
    }),
    db,
    {}
  );
  assert.equal(afterLogoutRes.status, 401);

  // Wrong password attempts trigger 429 lockout after 5 failures
  for (let i = 0; i < 4; i++) {
    const failRes = await handleApiRequest(
      new Request('http://localhost/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'WrongPassword' }),
      }),
      db,
      {}
    );
    assert.equal(failRes.status, 401);
  }

  const lockRes = await handleApiRequest(
    new Request('http://localhost/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'WrongPassword' }),
    }),
    db,
    {}
  );
  assert.equal(lockRes.status, 429);
});

test('Migration 0005, modular WebP media upload/serve/cleanup, SEO editing, and Sync image protection', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0001_init.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0005_product_seo_and_media.sql'));
  // Re-applying 0005 must remain idempotent via d1_migrations tracking
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0005_product_seo_and_media.sql'));

  const env = { ADMIN_SYNC_TOKEN: 'phase2-secret-token' };

  // Seed two products via Site 1 sync
  const syncRes = await handleApiRequest(
    new Request('http://localhost/api/sync/import-from-source', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({
        items: [
          {
            id: 'p-100',
            name: 'گرافیک RTX 5080',
            slug: 'rtx-5080',
            category: 'قطعات اصلی کامپیوتر',
            imageUrl: 'https://site1.example/rtx5080.jpg',
            sourceUrl: 'https://www.digikala.com/product/dkp-12345678/',
            currentPriceToman: 90000000,
          },
          {
            id: 'p-200',
            name: 'رم DDR5 32GB',
            slug: 'ram-ddr5-32gb',
            category: 'حافظه و ارتقا',
            currentPriceToman: 12000000,
          },
        ],
      }),
    }),
    db,
    env
  );
  assert.equal(syncRes.status, 200);

  // Reject invalid MIME type on upload-image
  const badUploadRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-100/upload-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({
        dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      }),
    }),
    db,
    env
  );
  assert.equal(badUploadRes.status, 400);

  // Upload valid minimal WebP container (RIFF + size + WEBP)
  const validWebpBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    0x0e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  const validWebpBase64 = Buffer.from(validWebpBytes).toString('base64');

  const uploadRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-100/upload-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({
        dataUrl: `data:image/webp;base64,${validWebpBase64}`,
        altText: 'نمای روبه‌روی کارت گرافیک RTX 5080',
        setAsPrimary: true,
      }),
    }),
    db,
    env
  );
  assert.equal(uploadRes.status, 201);
  const uploadJson = (await uploadRes.json()) as {
    image: { id: string; url: string };
    image_url: string;
    gallery_images: string[];
  };
  assert.ok(uploadJson.image.url.startsWith('/api/products/image/'));
  assert.equal(uploadJson.image_url, uploadJson.image.url);

  // Serve public WebP image with immutable cache header
  const serveRes = await handleApiRequest(
    new Request(`http://localhost${uploadJson.image.url}`),
    db,
    env
  );
  assert.equal(serveRes.status, 200);
  assert.equal(serveRes.headers.get('Content-Type'), 'image/webp');
  assert.equal(serveRes.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');

  // Admin PATCH updates SEO fields & checks slug uniqueness
  const duplicateSlugRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-100', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({ slug: 'ram-ddr5-32gb' }),
    }),
    db,
    env
  );
  assert.equal(duplicateSlugRes.status, 409);

  const patchRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-100', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({
        slug: 'rtx-5080-custom-slug',
        seo_title: 'خرید کارت گرافیک RTX 5080 با گارانتی اصلی',
        seo_description: 'بررسی مشخصات فنی و قیمت روز کارت گرافیک RTX 5080 در فروشگاه اگزو تک.',
        image_alt: 'کارت گرافیک RTX 5080 گیمینگ',
        description: 'توضیحات اختصاصی سئوشده',
        specs: [{ group: 'پردازنده گرافیکی', label: 'حافظه', value: '16GB GDDR7' }],
      }),
    }),
    db,
    env
  );
  assert.equal(patchRes.status, 200);

  // Re-sync from Site 1: custom /api/products/image/... & SEO fields MUST be preserved while price updates
  const resyncRes = await handleApiRequest(
    new Request('http://localhost/api/sync/import-from-source', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({
        items: [
          {
            id: 'p-100',
            name: 'گرافیک RTX 5080 آپدیت قیمت',
            category: 'قطعات اصلی کامپیوتر',
            imageUrl: 'https://site1.example/new-overwriting-attempt.jpg',
            sourceUrl: 'https://www.digikala.com/product/dkp-12345678/',
            currentPriceToman: 95000000,
          },
        ],
      }),
    }),
    db,
    env
  );
  assert.equal(resyncRes.status, 200);

  // Public detail endpoint returns SEO fields, updated price, preserved custom image_url, and MEDIA_BASE_URL support
  const detailRes = await handleApiRequest(
    new Request('http://localhost/api/products/rtx-5080-custom-slug'),
    db,
    { ...env, MEDIA_BASE_URL: 'https://cdn.vps.example/' }
  );
  assert.equal(detailRes.status, 200);
  const detailJson = (await detailRes.json()) as { item: Record<string, unknown> };
  assert.equal(detailJson.item.price_toman, 95000000);
  assert.equal(detailJson.item.seo_title, 'خرید کارت گرافیک RTX 5080 با گارانتی اصلی');
  assert.equal(detailJson.item.image_alt, 'کارت گرافیک RTX 5080 گیمینگ');
  assert.equal(
    detailJson.item.image_url,
    `https://cdn.vps.example${uploadJson.image.url}`
  );
  assert.equal('manual_price_lock' in detailJson.item, false);

  // Removing the uploaded image from gallery via PATCH cleans up product_images row
  const removeImgPatch = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-100', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'phase2-secret-token',
      },
      body: JSON.stringify({
        image_url: '',
        gallery_images: [],
      }),
    }),
    db,
    env
  );
  assert.equal(removeImgPatch.status, 200);
  const imgAfterCleanup = await handleApiRequest(
    new Request(`http://localhost${uploadJson.image.url}`),
    db,
    env
  );
  assert.equal(imgAfterCleanup.status, 404);
});

test('Digikala enrichment tries v1 then v2, preserves price/stock/manual description, and fails safely on 403/429', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0001_init.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0005_product_seo_and_media.sql'));

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, image_url, gallery_images_json, specs_json,
        description, price_toman, stock_status, is_visible, source_url, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'dk-prod',
      'dk-prod-slug',
      'کیبورد تست',
      '',
      'تجهیزات گیمینگ',
      '',
      '[]',
      '[]',
      'توضیحات دستی سئو ادمین',
      7500000,
      'in_stock',
      1,
      'https://www.digikala.com/product/dkp-987654/',
      now,
      now
    )
    .run();

  // 1. Both v1 and v2 return 429 -> must NOT clear or alter existing price or description
  const rateLimited = await fetchAndEnrichFromDigikala(db, 'dk-prod', {
    fetchImpl: async () => new Response('Too Many Requests', { status: 429 }),
  });
  assert.equal(rateLimited.ok, false);
  if (!rateLimited.ok) {
    assert.equal(rateLimited.status, 429);
  }
  const afterFailRow = await db
    .prepare('SELECT price_toman, description FROM products WHERE id = ?')
    .bind('dk-prod')
    .first<{ price_toman: number; description: string }>();
  assert.equal(afterFailRow?.price_toman, 7500000);
  assert.equal(afterFailRow?.description, 'توضیحات دستی سئو ادمین');

  // 2. v1 returns 403 -> falls back to v2 -> succeeds, fills brand/gallery/specs without overwriting manual description or price
  const calledUrls: string[] = [];
  const enriched = await fetchAndEnrichFromDigikala(db, 'dk-prod', {
    fetchImpl: async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      calledUrls.push(url);
      if (url.includes('/v1/products/987654/')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response(
        JSON.stringify({
          data: {
            product: {
              brand: { title_en: 'Razer', title_fa: 'ریزر' },
              images: {
                main: { url: ['https://dkstatic.example/main.jpg'] },
                list: [
                  { url: ['https://dkstatic.example/main.jpg'] },
                  { url: ['https://dkstatic.example/side.jpg'] },
                ],
              },
              specifications: [
                {
                  title: 'مشخصات کلی',
                  attributes: [{ title: 'نوع اتصال', values: ['سیمی', 'بی‌سیم'] }],
                },
              ],
              review: { description: '<p>توضیحات دیجیکالا</p>' },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[0].includes('/v1/products/987654/'));
  assert.ok(calledUrls[1].includes('/v2/product/987654/'));
  assert.equal(enriched.ok, true);
  if (enriched.ok) {
    assert.equal(enriched.endpointUsed, 'v2');
    assert.equal(enriched.item.brand, 'Razer');
    assert.deepEqual(enriched.item.gallery_images, [
      'https://dkstatic.example/main.jpg',
      'https://dkstatic.example/side.jpg',
    ]);
    assert.equal(enriched.item.image_url, 'https://dkstatic.example/main.jpg');
    assert.equal(enriched.item.specs.length, 1);
    assert.equal(enriched.item.specs[0].value, 'سیمی، بی‌سیم');
    // Existing manual description and price remain untouched
    assert.equal(enriched.item.description, 'توضیحات دستی سئو ادمین');
    assert.equal(enriched.item.price_toman, 7500000);
    assert.ok(enriched.item.digikala_synced_at.length > 0);
  }
});

test('extractDkpId and fetchDigikalaProductFromEdge handle Persian digits, redirects, cookie jars, HTML responses, and genuine 404', async () => {
  assert.equal(extractDkpId('۱۲۳۴۵۶'), '123456');
  assert.equal(extractDkpId('https://www.digikala.com/product/dkp-۹۸۷۶۵۴/mouse'), '987654');
  assert.equal(extractDkpId('https://site.example/?product_id=456789'), '456789');
  assert.equal(extractDkpId('https://api.digikala.com/v1/products/321654/'), '321654');
  assert.equal(extractDkpId('https://example.com/no-id-here'), null);

  // Genuine 404 on both endpoints stops after round 0 (2 calls, not 4)
  let notFoundCalls = 0;
  const notFoundRes = await fetchDigikalaProductFromEdge('555111', async () => {
    notFoundCalls++;
    return new Response(JSON.stringify({ status: 404 }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  assert.equal(notFoundRes.json, null);
  assert.equal(notFoundRes.lastStatus, 404);
  assert.equal(notFoundCalls, 2);

  // Redirect + Set-Cookie + HTML fallback -> round 1 succeeds with cookie jar
  let step = 0;
  const seenCookies: string[] = [];
  const redirectRes = await fetchDigikalaProductFromEdge('777888', async (_url, init) => {
    step++;
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    seenCookies.push(hdrs['Cookie'] || '');

    if (step === 1) {
      return new Response(null, {
        status: 302,
        headers: {
          location: '/v2/product/777888/',
          'set-cookie': 'dk_session=abc123; Path=/; HttpOnly',
        },
      });
    }

    return new Response(
      JSON.stringify({
        status: 200,
        data: { product: { id: 777888, images: { main: { url: ['https://dk.example/1.jpg'] } } } },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  assert.ok(redirectRes.json);
  assert.equal(step, 2);
  assert.equal(seenCookies[1], 'dk_session=abc123');
});

test('Migration 0006 adds updated_at to app_meta idempotently alongside 0004', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0001_init.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0002_hero_banners.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0003_admin_auth.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0004_default_banners.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0005_product_seo_and_media.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0006_site_settings.sql'));
  // Re-applying 0006 must stay idempotent via d1_migrations
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0006_site_settings.sql'));

  const colsRes = await db.prepare('PRAGMA table_info(app_meta)').all<{ name: string }>();
  const colNames = colsRes.results.map((c) => c.name);
  assert.ok(colNames.includes('key'));
  assert.ok(colNames.includes('value'));
  assert.ok(colNames.includes('updated_at'));

  const migRow = await db
    .prepare('SELECT name FROM d1_migrations WHERE name = ?')
    .bind('0006_site_settings.sql')
    .first<{ name: string }>();
  assert.equal(migRow?.name, '0006_site_settings.sql');
});

test('Public and admin siteSettings endpoints enforce auth, validate limits & URLs, and propagate to catalog', async () => {
  const db = createTestDb();
  const env = { ADMIN_SYNC_TOKEN: 'settings-admin-secret' };

  // Public defaults on /api/catalog and /api/settings
  const pubSettingsRes = await handleApiRequest(new Request('http://localhost/api/settings'), db, env);
  assert.equal(pubSettingsRes.status, 200);
  const pubSettingsJson = (await pubSettingsRes.json()) as {
    settings: {
      featuredSection: { enabled: boolean; title: string; limit: number };
      storeContact: { phone: string };
    };
  };
  assert.equal(pubSettingsJson.settings.featuredSection.enabled, true);
  assert.equal(pubSettingsJson.settings.featuredSection.limit, 4);
  assert.ok(pubSettingsJson.settings.storeContact.phone.length > 0);

  const catalogDefaultRes = await handleApiRequest(new Request('http://localhost/api/catalog'), db, env);
  assert.equal(catalogDefaultRes.status, 200);
  const catalogDefaultJson = (await catalogDefaultRes.json()) as {
    siteSettings?: { featuredSection: { limit: number } };
  };
  assert.equal(catalogDefaultJson.siteSettings?.featuredSection.limit, 4);

  // Unauthenticated admin access must return 401
  const unauthGet = await handleApiRequest(new Request('http://localhost/api/admin/settings'), db, env);
  assert.equal(unauthGet.status, 401);

  const unauthPut = await handleApiRequest(
    new Request('http://localhost/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ featuredSection: { enabled: false, title: 'x', subtitle: '', limit: 4 } }),
    }),
    db,
    env
  );
  assert.equal(unauthPut.status, 401);

  // Validation rejects out-of-range or non-integer limits
  for (const badLimit of [0, 13, 4.5]) {
    const badLimitRes = await handleApiRequest(
      new Request('http://localhost/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Sync-Token': 'settings-admin-secret',
        },
        body: JSON.stringify({
          featuredSection: { enabled: true, title: 'پیشنهاد ویژه', subtitle: '', limit: badLimit },
        }),
      }),
      db,
      env
    );
    assert.equal(badLimitRes.status, 400);
  }

  // Validation rejects empty title and dangerous URL schemes (javascript: / data:)
  const emptyTitleRes = await handleApiRequest(
    new Request('http://localhost/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'settings-admin-secret',
      },
      body: JSON.stringify({
        featuredSection: { enabled: true, title: '   ', subtitle: '', limit: 6 },
      }),
    }),
    db,
    env
  );
  assert.equal(emptyTitleRes.status, 400);

  for (const badUrl of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>']) {
    const xssRes = await handleApiRequest(
      new Request('http://localhost/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Sync-Token': 'settings-admin-secret',
        },
        body: JSON.stringify({
          storeContact: {
            phone: '021-88990011',
            workingHours: '۱۰ تا ۲۰',
            address: 'تهران',
            telegramUrl: badUrl,
            whatsappUrl: 'https://wa.me/989120000000',
            consultationNote: 'مشاوره رایگان',
          },
        }),
      }),
      db,
      env
    );
    assert.equal(xssRes.status, 400);
  }

  // Valid PUT persists settings with updated_at and propagates to /api/catalog
  const validPutRes = await handleApiRequest(
    new Request('http://localhost/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'settings-admin-secret',
      },
      body: JSON.stringify({
        featuredSection: {
          enabled: false,
          title: 'منتخب سخت‌افزار گیمینگ',
          subtitle: 'ارسال فوری به سراسر کشور',
          limit: 8,
        },
        storeContact: {
          phone: '۰۲۱-۷۷۸۸۹۹۰۰',
          workingHours: 'همه‌روزه ۹ تا ۲۱',
          address: 'تهران، خیابان ولیعصر، پلاک ۱۲',
          telegramUrl: 'https://t.me/exotech_store',
          whatsappUrl: 'https://wa.me/989121112233',
          consultationNote: 'پیش از ثبت سفارش موجودی را استعلام بگیرید.',
        },
      }),
    }),
    db,
    env
  );
  assert.equal(validPutRes.status, 200);

  const metaRow = await db
    .prepare('SELECT value, updated_at FROM app_meta WHERE key = ?')
    .bind('featured_section')
    .first<{ value: string; updated_at: string }>();
  assert.ok(metaRow);
  assert.ok(metaRow.updated_at.length > 0);

  const catalogUpdatedRes = await handleApiRequest(new Request('http://localhost/api/catalog'), db, env);
  assert.equal(catalogUpdatedRes.status, 200);
  const catalogUpdatedJson = (await catalogUpdatedRes.json()) as {
    siteSettings?: {
      featuredSection: { enabled: boolean; title: string; limit: number };
      storeContact: { phone: string; telegramUrl: string };
    };
  };
  assert.equal(catalogUpdatedJson.siteSettings?.featuredSection.enabled, false);
  assert.equal(catalogUpdatedJson.siteSettings?.featuredSection.title, 'منتخب سخت‌افزار گیمینگ');
  assert.equal(catalogUpdatedJson.siteSettings?.featuredSection.limit, 8);
  assert.equal(catalogUpdatedJson.siteSettings?.storeContact.phone, '۰۲۱-۷۷۸۸۹۹۰۰');
  assert.equal(catalogUpdatedJson.siteSettings?.storeContact.telegramUrl, 'https://t.me/exotech_store');
});

test('PATCH /api/admin/products/:id/flags toggles flags safely and featured filter works', async () => {
  const db = createTestDb();
  const env = { ADMIN_SYNC_TOKEN: 'flags-admin-secret' };
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_featured, is_visible,
        updated_at, created_at, reference_price_toman, manual_price_lock
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('p-flag-1', 'gpu-flag-1', 'کارت گرافیک تست', 'ASUS', 'قطعات اصلی کامپیوتر', 55000000, 'in_stock', 0, 1, now, now, 50000000, 1)
    .run();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_featured, is_visible,
        updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('p-flag-2', 'cpu-flag-2', 'پردازنده تست', 'Intel', 'قطعات اصلی کامپیوتر', 22000000, 'call', 1, 1, now, now)
    .run();

  // Unauthenticated check
  const unauthRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-flag-1/flags', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_featured: true }),
    }),
    db,
    env
  );
  assert.equal(unauthRes.status, 401);

  // Invalid body check
  const invalidRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-flag-1/flags', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'flags-admin-secret',
      },
      body: JSON.stringify({}),
    }),
    db,
    env
  );
  assert.equal(invalidRes.status, 400);

  // Toggle is_featured=true and is_visible=false on p-flag-1
  const toggleRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products/p-flag-1/flags', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'flags-admin-secret',
      },
      body: JSON.stringify({ is_featured: true, is_visible: false }),
    }),
    db,
    env
  );
  assert.equal(toggleRes.status, 200);
  const toggleJson = (await toggleRes.json()) as {
    item: { is_featured: boolean; is_visible: boolean; price_toman: number };
  };
  assert.equal(toggleJson.item.is_featured, true);
  assert.equal(toggleJson.item.is_visible, false);
  assert.equal(toggleJson.item.price_toman, 55000000);

  // Verify price/lock columns were untouched in DB
  const rawRow = await db
    .prepare('SELECT price_toman, stock_status, reference_price_toman, manual_price_lock FROM products WHERE id = ?')
    .bind('p-flag-1')
    .first<{ price_toman: number; stock_status: string; reference_price_toman: number; manual_price_lock: number }>();
  assert.equal(rawRow?.price_toman, 55000000);
  assert.equal(rawRow?.stock_status, 'in_stock');
  assert.equal(rawRow?.reference_price_toman, 50000000);
  assert.equal(rawRow?.manual_price_lock, 1);

  // Filter=featured returns both featured products and accurate counts.featured
  const featuredListRes = await handleApiRequest(
    new Request('http://localhost/api/admin/products?filter=featured', {
      headers: { 'X-Admin-Sync-Token': 'flags-admin-secret' },
    }),
    db,
    env
  );
  assert.equal(featuredListRes.status, 200);
  const featuredListJson = (await featuredListRes.json()) as {
    items: Array<{ id: string }>;
    counts: { all: number; featured: number; hidden: number };
  };
  assert.equal(featuredListJson.counts.all, 2);
  assert.equal(featuredListJson.counts.featured, 2);
  assert.equal(featuredListJson.counts.hidden, 1);
  assert.equal(featuredListJson.items.length, 2);
});

test('POST /api/admin/sync-from-source and GET /api/admin/sync-logs enforce auth, sync from source, and log successes/errors', async () => {
  const db = createTestDb();
  const baseEnv = {
    ADMIN_SYNC_TOKEN: 'admin-sync-secret',
  };

  // Unauthenticated checks
  const unauthSync = await handleApiRequest(
    new Request('http://localhost/api/admin/sync-from-source', { method: 'POST' }),
    db,
    baseEnv
  );
  assert.equal(unauthSync.status, 401);

  const unauthLogs = await handleApiRequest(new Request('http://localhost/api/admin/sync-logs'), db, baseEnv);
  assert.equal(unauthLogs.status, 401);

  // Missing SOURCE_CATALOG_URL returns clear 400
  const missingSourceRes = await handleApiRequest(
    new Request('http://localhost/api/admin/sync-from-source', {
      method: 'POST',
      headers: { 'X-Admin-Sync-Token': 'admin-sync-secret' },
    }),
    db,
    baseEnv
  );
  assert.equal(missingSourceRes.status, 400);

  const fullEnv = {
    ADMIN_SYNC_TOKEN: 'admin-sync-secret',
    SOURCE_CATALOG_URL: 'https://secret-site1.internal/export.json',
    SOURCE_CATALOG_TOKEN: 'top-secret-site1-token',
  };

  const originalFetch = globalThis.fetch;
  try {
    let seenSourceAuthHeader = '';
    globalThis.fetch = (async (_input, init) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      seenSourceAuthHeader = hdrs['X-Sync-Secret'] || '';
      return new Response(
        JSON.stringify({
          mode: 'merge',
          items: [
            {
              id: 'sync-item-1',
              name: 'مادربرد ASUS Z790',
              category: 'قطعات اصلی کامپیوتر',
              currentPriceToman: 18500000,
              shopCostToman: 16000000,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const okSyncRes = await handleApiRequest(
      new Request('http://localhost/api/admin/sync-from-source', {
        method: 'POST',
        headers: { 'X-Admin-Sync-Token': 'admin-sync-secret' },
      }),
      db,
      fullEnv
    );
    assert.equal(okSyncRes.status, 200);
    const okReport = (await okSyncRes.json()) as { upsertedCount: number; sourceCount: number };
    assert.equal(okReport.sourceCount, 1);
    assert.equal(okReport.upsertedCount, 1);
    assert.equal(seenSourceAuthHeader, 'top-secret-site1-token');
    assert.equal(JSON.stringify(okReport).includes('top-secret-site1-token'), false);

    // Failed source fetch logs error and strips URLs
    globalThis.fetch = (async () => {
      throw new Error('connect ECONNREFUSED https://secret-site1.internal/export.json');
    }) as typeof fetch;

    const failSyncRes = await handleApiRequest(
      new Request('http://localhost/api/admin/sync-from-source', {
        method: 'POST',
        headers: { 'X-Admin-Sync-Token': 'admin-sync-secret' },
      }),
      db,
      fullEnv
    );
    assert.equal(failSyncRes.status, 502);
    const failJson = (await failSyncRes.json()) as { error: string };
    assert.equal(failJson.error.includes('secret-site1.internal'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Insert 5 more historical logs to ensure GET /api/admin/sync-logs caps at 5
  for (let i = 0; i < 5; i++) {
    await db
      .prepare(
        'INSERT INTO sync_logs (id, synced_at, source_count, upserted_count, deleted_count, status, message) VALUES (?, ?, 1, 1, 0, ?, ?)'
      )
      .bind(`old-log-${i}`, `2025-01-0${i + 1}T00:00:00.000Z`, 'success', 'older')
      .run();
  }

  const logsRes = await handleApiRequest(
    new Request('http://localhost/api/admin/sync-logs', {
      headers: { 'X-Admin-Sync-Token': 'admin-sync-secret' },
    }),
    db,
    fullEnv
  );
  assert.equal(logsRes.status, 200);
  const logsJson = (await logsRes.json()) as {
    lastSuccessfulSyncAt: string | null;
    lastSync: { status: string; message: string } | null;
    logs: Array<{ status: string }>;
  };
  assert.ok(logsJson.lastSuccessfulSyncAt);
  assert.equal(logsJson.logs.length, 5);
  assert.equal(logsJson.lastSync?.status, 'error');
  assert.equal(logsJson.lastSync?.message.includes('secret-site1.internal'), false);
});

const TEST_HTML_TEMPLATE = `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <title>Default Title</title>
    <meta name="description" content="Default Description" />
    <meta property="og:title" content="Default OG" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`;

test('SEO engine enforces smart indexing guard on preview domains and enables full SEO on custom domains', async () => {
  const db = createTestDb();
  const getTemplateHtml = async () => TEST_HTML_TEMPLATE;

  // 1. workers.dev preview domain -> noindex + Disallow: /
  const previewRobots = await handleSeoRequest({
    request: new Request('https://exo-tech-storefront.myuser.workers.dev/robots.txt'),
    db,
    env: {},
    getTemplateHtml,
  });
  assert.ok(previewRobots);
  assert.equal(previewRobots.status, 200);
  assert.equal(previewRobots.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(await previewRobots.text(), 'User-agent: *\nDisallow: /\n');

  const previewHome = await handleSeoRequest({
    request: new Request('https://exo-tech-storefront.myuser.workers.dev/'),
    db,
    env: {},
    getTemplateHtml,
  });
  assert.ok(previewHome);
  assert.equal(previewHome.status, 200);
  assert.equal(previewHome.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const previewHtml = await previewHome.text();
  assert.ok(previewHtml.includes('<meta name="robots" content="noindex, nofollow" />'));

  // 2. Real custom domain via x-forwarded headers (VPS) -> full SEO + robots.txt Allow + Sitemap
  const vpsRobots = await handleSeoRequest({
    request: new Request('http://127.0.0.1:3000/robots.txt', {
      headers: {
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'exotech.ir',
      },
    }),
    db,
    env: {},
    getTemplateHtml,
  });
  assert.ok(vpsRobots);
  assert.equal(vpsRobots.headers.get('X-Robots-Tag'), null);
  const vpsRobotsTxt = await vpsRobots.text();
  assert.ok(vpsRobotsTxt.includes('Allow: /'));
  assert.ok(vpsRobotsTxt.includes('Disallow: /api/'));
  assert.ok(vpsRobotsTxt.includes('Disallow: /aدmin'));
  assert.ok(vpsRobotsTxt.includes('Disallow: /a%D8%AFmin'));
  assert.ok(vpsRobotsTxt.includes('Sitemap: https://exotech.ir/sitemap.xml'));

  // Preview domain keeps noindex, nofollow even when search params are present
  const previewSearchHome = await handleSeoRequest({
    request: new Request('https://exo-tech-storefront.myuser.workers.dev/?q=rtx&page=2'),
    db,
    env: {},
    getTemplateHtml,
  });
  assert.ok(previewSearchHome);
  assert.equal(previewSearchHome.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const previewSearchHtml = await previewSearchHome.text();
  assert.ok(previewSearchHtml.includes('<meta name="robots" content="noindex, nofollow" />'));

  // 3. ALLOW_SEARCH_INDEXING='true' overrides temporary domain guard
  const overrideHome = await handleSeoRequest({
    request: new Request('https://preview.pages.dev/'),
    db,
    env: { ALLOW_SEARCH_INDEXING: 'true', PUBLIC_SITE_URL: 'https://shop.exotech.ir' },
    getTemplateHtml,
  });
  assert.ok(overrideHome);
  assert.equal(overrideHome.headers.get('X-Robots-Tag'), null);
  const overrideHtml = await overrideHome.text();
  assert.ok(
    overrideHtml.includes('<meta name="robots" content="index, follow, max-image-preview:large" />')
  );
  assert.ok(overrideHtml.includes('<link rel="canonical" href="https://shop.exotech.ir/" />'));
});

test('SEO engine injects Product SSR, JSON-LD, XSS-safe escaping, Soft-404 handling, Home canonicals, and Sitemap', async () => {
  const db = createTestDb();
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0005_product_seo_and_media.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0006_site_settings.sql'));
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, image_url, gallery_images_json, specs_json,
        description, seo_title, seo_description, image_alt, price_toman, stock_status,
        warranty, is_featured, is_visible, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'prod-seo-1',
      'asus-rtx-4080',
      'کارت گرافیک ASUS </script><script>alert(1)</script> RTX 4080',
      'ASUS',
      'قطعات اصلی کامپیوتر',
      '/api/products/image/img-1',
      JSON.stringify(['/api/products/image/img-1', '/images/gpu-card.svg']),
      JSON.stringify([{ label: 'حافظه', value: '16GB GDDR6X' }]),
      'توضیحات فنی کارت گرافیک رده‌بالا',
      '',
      '',
      'تصویر کارت گرافیک RTX 4080',
      65000000,
      'in_stock',
      '۳۶ ماه گارانتی الماس',
      1,
      1,
      now,
      now
    )
    .run();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('prod-call-0', 'custom-pc-call', 'سیستم رندرینگ سفارشی', 'MSI', 'لپ‌تاپ', 0, 'call', 1, now, now)
    .run();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('prod-hidden', 'secret-hidden-gpu', 'کالای مخفی', 'ASUS', 'مانیتور', 10000000, 'in_stock', 0, now, now)
    .run();

  await db
    .prepare('INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(
      'store_contact',
      JSON.stringify({
        phone: '021-88990011',
        workingHours: '۹ تا ۱۸',
        address: 'تهران، ولیعصر',
        telegramUrl: 'https://t.me/exotech_test',
        whatsappUrl: 'https://wa.me/989120000000',
        consultationNote: 'مشاوره',
      }),
      now
    )
    .run();

  const env = {
    PUBLIC_SITE_URL: 'https://exotech.ir',
    MEDIA_BASE_URL: 'https://cdn.exotech.ir',
  };
  const getTemplateHtml = async () => TEST_HTML_TEMPLATE;

  // 1. Visible product SSR + JSON-LD + XSS protection
  const prodRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/product/asus-rtx-4080'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(prodRes);
  assert.equal(prodRes.status, 200);
  const prodHtml = await prodRes.text();
  assert.ok(prodHtml.includes('<link rel="canonical" href="https://exotech.ir/product/asus-rtx-4080" />'));
  assert.ok(prodHtml.includes('<meta property="og:type" content="product" />'));
  assert.ok(prodHtml.includes('<meta property="og:image" content="https://cdn.exotech.ir/api/products/image/img-1" />'));
  assert.equal(prodHtml.includes('<script>alert(1)</script>'), false);
  assert.ok(prodHtml.includes('\\u003c/script\\u003e'));
  assert.ok(prodHtml.includes('"priceCurrency":"IRR"'));
  assert.ok(prodHtml.includes('"price":650000000'));
  assert.ok(prodHtml.includes('"availability":"https://schema.org/InStock"'));
  assert.ok(prodHtml.includes('"@type":"BreadcrumbList"'));
  assert.ok(prodHtml.includes('<div id="root"></div>'));
  assert.ok(prodHtml.includes('<noscript><div dir="rtl"'));
  assert.ok(prodHtml.includes('<h1 dir="auto">'));
  assert.ok(prodHtml.includes('16GB GDDR6X'));

  // 2. Call-for-price product with price_toman=0 omits price in Offer & uses PreOrder
  const callRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/product/custom-pc-call'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(callRes);
  assert.equal(callRes.status, 200);
  const callHtml = await callRes.text();
  assert.ok(callHtml.includes('<div id="root"></div>'));
  assert.ok(callHtml.includes('"availability":"https://schema.org/PreOrder"'));
  assert.equal(callHtml.includes('"priceCurrency"'), false);

  // 3. Soft-404 fix: hidden, missing, or malformed slug returns HTTP 404 + noindex
  for (const badPath of ['/product/secret-hidden-gpu', '/product/does-not-exist', '/product/%E0%A4%A']) {
    const notFoundRes = await handleSeoRequest({
      request: new Request(`https://exotech.ir${badPath}`),
      db,
      env,
      getTemplateHtml,
    });
    assert.ok(notFoundRes);
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    const html404 = await notFoundRes.text();
    assert.ok(html404.includes('<div id="root"></div>'));
    assert.ok(html404.includes('<noscript><div dir="rtl"'));
    assert.ok(html404.includes('محصول یافت نشد | اگزو تک'));
    assert.ok(html404.includes('<meta name="robots" content="noindex, nofollow" />'));
  }

  // 4. Homepage canonicals, clean category/brand indexation vs noindex,follow on search/filter/pagination, + JSON-LD
  const catHomeRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/?category=%D9%84%D9%BE%E2%80%8C%D8%AA%D8%A7%D9%BE'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(catHomeRes);
  assert.equal(catHomeRes.headers.get('X-Robots-Tag'), null);
  const catHomeHtml = await catHomeRes.text();
  assert.ok(catHomeHtml.includes('<div id="root"></div>'));
  assert.ok(catHomeHtml.includes('<noscript><div dir="rtl"'));
  assert.ok(catHomeHtml.includes('<title>قیمت و خرید لپ‌تاپ | اگزو تک</title>'));
  assert.ok(
    catHomeHtml.includes('<meta name="robots" content="index, follow, max-image-preview:large" />')
  );
  assert.ok(
    catHomeHtml.includes(
      '<link rel="canonical" href="https://exotech.ir/?category=%D9%84%D9%BE%E2%80%8C%D8%AA%D8%A7%D9%BE" />'
    )
  );
  assert.ok(catHomeHtml.includes('"@type":"Organization"'));
  assert.ok(catHomeHtml.includes('021-88990011'));
  assert.ok(catHomeHtml.includes('https://t.me/exotech_test'));
  assert.ok(catHomeHtml.includes('"@type":"SearchAction"'));

  const brandHomeRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/?brand=ASUS'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(brandHomeRes);
  assert.equal(brandHomeRes.headers.get('X-Robots-Tag'), null);
  const brandHomeHtml = await brandHomeRes.text();
  assert.ok(
    brandHomeHtml.includes('<meta name="robots" content="index, follow, max-image-preview:large" />')
  );
  assert.ok(brandHomeHtml.includes('<link rel="canonical" href="https://exotech.ir/?brand=ASUS" />'));

  for (const duplicateQuery of [
    '?category=%D9%84%D9%BE%E2%80%8C%D8%AA%D8%A7%D9%BE&q=asus&sort=cheapest&page=2',
    '?q=rtx',
    '?sort=expensive',
    '?minPrice=1000000',
    '?page=2',
  ]) {
    const searchHomeRes = await handleSeoRequest({
      request: new Request(`https://exotech.ir/${duplicateQuery}`),
      db,
      env,
      getTemplateHtml,
    });
    assert.ok(searchHomeRes);
    assert.equal(searchHomeRes.headers.get('X-Robots-Tag'), 'noindex, follow');
    const searchHomeHtml = await searchHomeRes.text();
    assert.ok(searchHomeHtml.includes('<meta name="robots" content="noindex, follow" />'));
    assert.ok(searchHomeHtml.includes('<link rel="canonical" href="https://exotech.ir/" />'));
  }

  // 5. Dynamic sitemap.xml includes visible products & categories, excludes hidden & admin products/routes
  const sitemapRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/sitemap.xml'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(sitemapRes);
  assert.equal(sitemapRes.status, 200);
  assert.equal(sitemapRes.headers.get('Content-Type'), 'application/xml; charset=utf-8');
  assert.equal(sitemapRes.headers.get('Cache-Control'), 'public, max-age=1800');
  const sitemapXml = await sitemapRes.text();
  assert.ok(sitemapXml.includes('<loc>https://exotech.ir/</loc>'));
  assert.ok(sitemapXml.includes('<loc>https://exotech.ir/product/asus-rtx-4080</loc>'));
  assert.ok(sitemapXml.includes('<loc>https://exotech.ir/product/custom-pc-call</loc>'));
  assert.equal(sitemapXml.includes('secret-hidden-gpu'), false);
  assert.equal(sitemapXml.includes('aدmin'), false);
  assert.equal(sitemapXml.includes('a%D8%AFmin'), false);

  // 6. Admin route matching, wrangler.json run_worker_first, and Worker X-Robots-Tag: noindex, nofollow
  assert.equal(isAdminRoutePath('/aدmin'), true);
  assert.equal(isAdminRoutePath('/a%D8%AFmin'), true);
  assert.equal(isAdminRoutePath('/a%d8%afmin'), true);
  assert.equal(isAdminRoutePath('/aدmin/'), true);
  assert.equal(isAdminRoutePath('/'), false);
  assert.equal(isAdminRoutePath('/admin'), false);
  assert.equal(isAdminRoutePath('/product/aدmin'), false);

  const wranglerConfig = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'wrangler.json'), 'utf-8')
  ) as { assets?: { run_worker_first?: string[] } };
  const runWorkerFirst = wranglerConfig.assets?.run_worker_first ?? [];
  assert.ok(runWorkerFirst.includes('/aدmin'));
  assert.ok(runWorkerFirst.includes('/a%D8%AFmin'));

  let assetsFetchUrls: string[] = [];
  const mockWorkerEnv = {
    DB: db,
    PUBLIC_SITE_URL: 'https://exotech.ir',
    ASSETS: {
      fetch: async (req: Request) => {
        assetsFetchUrls.push(new URL(req.url).pathname);
        return new Response(TEST_HTML_TEMPLATE, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  for (const adminUrl of [
    'https://exotech.ir/a%D8%AFmin',
    'https://exotech.ir/a%d8%afmin',
    'https://exotech.ir/aدmin',
  ]) {
    assetsFetchUrls = [];
    const adminRouteRes = await workerHandler.fetch(new Request(adminUrl), mockWorkerEnv);
    assert.equal(adminRouteRes.status, 200);
    assert.equal(adminRouteRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(assetsFetchUrls.length, 1);
    const adminHtml = await adminRouteRes.text();
    assert.ok(adminHtml.includes('<div id="root"></div>'));
  }

  assetsFetchUrls = [];
  const staticAssetRes = await workerHandler.fetch(
    new Request('https://exotech.ir/assets/app.js'),
    mockWorkerEnv
  );
  assert.equal(staticAssetRes.status, 200);
  assert.equal(staticAssetRes.headers.get('X-Robots-Tag'), null);
  assert.deepEqual(assetsFetchUrls, ['/assets/app.js']);

  assetsFetchUrls = [];
  const workerProductRes = await workerHandler.fetch(
    new Request('https://exotech.ir/product/asus-rtx-4080'),
    mockWorkerEnv
  );
  assert.equal(workerProductRes.status, 200);
  assert.deepEqual(assetsFetchUrls, ['/index.html']);
  const workerProductHtml = await workerProductRes.text();
  assert.ok(workerProductHtml.includes('<meta property="og:type" content="product" />'));
});

test('checkoutSettings validation, customer Email OTP auth, mandatory login checkout, server-side pricing, and Mock payment lifecycle', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0006_site_settings.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0007_customers_and_orders.sql'));

  const env = { ADMIN_SYNC_TOKEN: 'checkout-admin-secret' };
  const now = new Date().toISOString();

  // Seed products: valid in_stock, out_of_stock, call, hidden, and zero-price
  const insertProductSql = `INSERT INTO products (
    id, slug, name, brand, category, image_url, price_toman, stock_status, is_visible, updated_at, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  await db.batch([
    db.prepare(insertProductSql).bind('prod-ok', 'ok-mouse', 'ماوس گیمینگ', 'Logitech', 'تجهیزات گیمینگ', '/images/m.svg', 3_000_000, 'in_stock', 1, now, now),
    db.prepare(insertProductSql).bind('prod-oos', 'oos-gpu', 'گرافیک ناموجود', 'ASUS', 'قطعات اصلی کامپیوتر', '', 40_000_000, 'out_of_stock', 1, now, now),
    db.prepare(insertProductSql).bind('prod-call', 'call-cpu', 'پردازنده استعلامی', 'AMD', 'قطعات اصلی کامپیوتر', '', 20_000_000, 'call', 1, now, now),
    db.prepare(insertProductSql).bind('prod-hidden', 'hidden-ram', 'رم مخفی', 'Corsair', 'حافظه و ارتقا', '', 5_000_000, 'in_stock', 0, now, now),
    db.prepare(insertProductSql).bind('prod-zero', 'zero-pad', 'پد قیمت صفر', 'Razer', 'لوازم جانبی', '', 0, 'in_stock', 1, now, now),
  ]);

  // 1. Configure checkoutSettings: 150,000 shipping, free over 5,000,000
  const badShipRes = await handleApiRequest(
    new Request('http://localhost/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'checkout-admin-secret',
      },
      body: JSON.stringify({
        checkoutSettings: { shippingCostToman: -50, freeShippingThresholdToman: 0 },
      }),
    }),
    db,
    env
  );
  assert.equal(badShipRes.status, 400);

  const okShipRes = await handleApiRequest(
    new Request('http://localhost/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'checkout-admin-secret',
      },
      body: JSON.stringify({
        checkoutSettings: { shippingCostToman: 150_000, freeShippingThresholdToman: 5_000_000 },
      }),
    }),
    db,
    env
  );
  assert.equal(okShipRes.status, 200);
  const shipJson = (await okShipRes.json()) as {
    settings: { checkoutSettings: { shippingCostToman: number; freeShippingThresholdToman: number } };
  };
  assert.equal(shipJson.settings.checkoutSettings.shippingCostToman, 150_000);
  assert.equal(shipJson.settings.checkoutSettings.freeShippingThresholdToman, 5_000_000);

  // 2. Guest checkout MUST be rejected with 401
  const guestCheckout = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-ok', quantity: 1 }],
        recipientName: 'علی رضایی',
        recipientPhone: '09123456789',
        province: 'تهران',
        city: 'تهران',
        postalCode: '1234567890',
        address: 'خیابان ولیعصر، پلاک ۱۰',
      }),
    }),
    db,
    env
  );
  assert.equal(guestCheckout.status, 401);

  // 3. Customer Email OTP auth flow
  const otpReqRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer1@example.com' }),
    }),
    db,
    env
  );
  assert.equal(otpReqRes.status, 200);
  const otpReqJson = (await otpReqRes.json()) as { ok: boolean; devCode?: string };
  assert.equal(otpReqJson.ok, true);
  assert.ok(otpReqJson.devCode && /^\d{6}$/.test(otpReqJson.devCode));

  // Wrong OTP returns 401
  const wrongOtpRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer1@example.com', code: '000000' }),
    }),
    db,
    env
  );
  assert.equal(wrongOtpRes.status, 401);

  // Valid OTP returns sessionToken + HttpOnly cookie
  const verifyRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer1@example.com', code: otpReqJson.devCode }),
    }),
    db,
    env
  );
  assert.equal(verifyRes.status, 200);
  assert.ok(verifyRes.headers.get('Set-Cookie')?.includes('exo_cust_sid='));
  const verifyJson = (await verifyRes.json()) as {
    sessionToken: string;
    customer: { id: string; email: string };
  };
  assert.ok(verifyJson.sessionToken.length >= 32);
  assert.equal(verifyJson.customer.email, 'buyer1@example.com');

  // 4. Reject out_of_stock, call, hidden, and zero-price items in checkout
  for (const invalidProdId of ['prod-oos', 'prod-call', 'prod-hidden', 'prod-zero', 'non-existent']) {
    const badItemRes = await handleApiRequest(
      new Request('http://localhost/api/orders/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Customer-Session': verifyJson.sessionToken,
        },
        body: JSON.stringify({
          items: [{ productId: invalidProdId, quantity: 1 }],
          recipientName: 'علی رضایی',
          recipientPhone: '09123456789',
          province: 'تهران',
          city: 'تهران',
          postalCode: '1234567890',
          address: 'خیابان ولیعصر، پلاک ۱۰',
        }),
      }),
      db,
      env
    );
    assert.equal(badItemRes.status, 400);
  }

  // 5. Valid checkout (qty=1 -> 3,000,000 < 5,000,000 threshold -> shipping 150,000, total 3,150,000)
  const checkoutRes1 = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': verifyJson.sessionToken,
      },
      body: JSON.stringify({
        items: [{ productId: 'prod-ok', quantity: 1, price_toman: 1 }], // client price must be ignored
        recipientName: 'علی رضایی',
        recipientPhone: '۰۹۱۲۳۴۵۶۷۸۹',
        province: 'تهران',
        city: 'تهران',
        postalCode: '۱۲۳۴۵۶۷۸۹۰',
        address: 'خیابان ولیعصر، مجتمع فناوری، واحد ۱۲',
        notes: 'تماس پیش از ارسال',
      }),
    }),
    db,
    env
  );
  assert.equal(checkoutRes1.status, 201);
  const checkoutJson1 = (await checkoutRes1.json()) as {
    order: {
      order_code: string;
      subtotal_toman: number;
      shipping_toman: number;
      total_toman: number;
      status: string;
      gateway_provider: string;
    };
    paymentUrl: string;
    authority: string;
  };
  assert.equal(checkoutJson1.order.order_code, 'EXO-10001');
  assert.equal(checkoutJson1.order.subtotal_toman, 3_000_000);
  assert.equal(checkoutJson1.order.shipping_toman, 150_000);
  assert.equal(checkoutJson1.order.total_toman, 3_150_000);
  assert.equal(checkoutJson1.order.status, 'pending_payment');
  assert.equal(checkoutJson1.order.gateway_provider, 'mock');
  assert.ok(checkoutJson1.paymentUrl.startsWith('/payment/mock?orderCode=EXO-10001&authority=MOCK-'));

  // Profile was updated for future auto-fill
  const meRes = await handleApiRequest(
    new Request('http://localhost/api/customer/me', {
      headers: { 'X-Customer-Session': verifyJson.sessionToken },
    }),
    db,
    env
  );
  assert.equal(meRes.status, 200);
  const meJson = (await meRes.json()) as { customer: { full_name: string; phone: string; postal_code: string } };
  assert.equal(meJson.customer.full_name, 'علی رضایی');
  assert.equal(meJson.customer.phone, '09123456789');
  assert.equal(meJson.customer.postal_code, '1234567890');

  // Mock info endpoint validates authority
  const mockInfoRes = await handleApiRequest(
    new Request(
      `http://localhost/api/payment/mock-info?orderCode=EXO-10001&authority=${encodeURIComponent(checkoutJson1.authority)}`
    ),
    db,
    env
  );
  assert.equal(mockInfoRes.status, 200);
  const mockInfoJson = (await mockInfoRes.json()) as { info: { totalToman: number } };
  assert.equal(mockInfoJson.info.totalToman, 3_150_000);

  // 6. POST /api/payment/mock-complete (success) -> 302 redirect & marks paid
  const mockSuccessRes = await handleApiRequest(
    new Request('http://localhost/api/payment/mock-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        orderCode: 'EXO-10001',
        authority: checkoutJson1.authority,
        action: 'success',
      }).toString(),
    }),
    db,
    env
  );
  assert.equal(mockSuccessRes.status, 302);
  const successLocation = mockSuccessRes.headers.get('Location') ?? '';
  assert.ok(successLocation.includes('/order-result?status=success&orderCode=EXO-10001&refId='));
  const firstRefId = new URL(successLocation).searchParams.get('refId');
  assert.ok(firstRefId && firstRefId.length >= 6);

  // Duplicate verification on already-paid order must keep original refId and NOT mutate paid_at
  const dupMockRes = await handleApiRequest(
    new Request('http://localhost/api/payment/mock-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderCode: 'EXO-10001',
        authority: checkoutJson1.authority,
        action: 'cancel',
      }),
    }),
    db,
    env
  );
  assert.equal(dupMockRes.status, 302);
  const dupLocation = dupMockRes.headers.get('Location') ?? '';
  assert.ok(dupLocation.includes(`status=success&orderCode=EXO-10001&refId=${firstRefId}`));

  // 7. Second order (qty=2 -> 6,000,000 >= 5,000,000 -> free shipping) + cancel flow
  const checkoutRes2 = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': verifyJson.sessionToken,
      },
      body: JSON.stringify({
        items: [{ productId: 'prod-ok', quantity: 2 }],
        recipientName: 'علی رضایی',
        recipientPhone: '09123456789',
        province: 'تهران',
        city: 'تهران',
        postalCode: '1234567890',
        address: 'خیابان ولیعصر، مجتمع فناوری، واحد ۱۲',
      }),
    }),
    db,
    env
  );
  assert.equal(checkoutRes2.status, 201);
  const checkoutJson2 = (await checkoutRes2.json()) as {
    order: { order_code: string; shipping_toman: number; total_toman: number };
    authority: string;
  };
  assert.equal(checkoutJson2.order.order_code, 'EXO-10002');
  assert.equal(checkoutJson2.order.shipping_toman, 0);
  assert.equal(checkoutJson2.order.total_toman, 6_000_000);

  const mockCancelRes = await handleApiRequest(
    new Request('http://localhost/api/payment/mock-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        orderCode: 'EXO-10002',
        authority: checkoutJson2.authority,
        action: 'cancel',
      }).toString(),
    }),
    db,
    env
  );
  assert.equal(mockCancelRes.status, 302);
  assert.ok((mockCancelRes.headers.get('Location') ?? '').includes('status=failed&orderCode=EXO-10002'));

  // 8. GET /api/orders/my returns buyer1's 2 orders, and another buyer sees 0 orders
  const myOrdersRes = await handleApiRequest(
    new Request('http://localhost/api/orders/my', {
      headers: { 'X-Customer-Session': verifyJson.sessionToken },
    }),
    db,
    env
  );
  assert.equal(myOrdersRes.status, 200);
  const myOrdersJson = (await myOrdersRes.json()) as {
    orders: Array<{ order_code: string; status: string; ref_id: string; paid_at: string | null }>;
  };
  assert.equal(myOrdersJson.orders.length, 2);
  const paidOrder = myOrdersJson.orders.find((o) => o.order_code === 'EXO-10001');
  const failedOrder = myOrdersJson.orders.find((o) => o.order_code === 'EXO-10002');
  assert.equal(paidOrder?.status, 'paid');
  assert.equal(paidOrder?.ref_id, firstRefId);
  assert.ok(paidOrder?.paid_at);
  assert.equal(failedOrder?.status, 'failed');
});

test('Zarinpal REST v4 sandbox/production request, callback verify with server total, and duplicate-verify prevention', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0007_customers_and_orders.sql'));

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('zp-prod', 'zp-keyboard', 'کیبورد مکانیکال', 'Razer', 'تجهیزات گیمینگ', 4_500_000, 'in_stock', 1, now, now)
    .run();

  // Authenticate customer
  const otpRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'zp@example.com' }),
    }),
    db,
    {}
  );
  const { devCode } = (await otpRes.json()) as { devCode: string };
  const loginRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'zp@example.com', code: devCode }),
    }),
    db,
    {}
  );
  const { customer } = (await loginRes.json()) as {
    customer: {
      id: string;
      email: string;
      full_name: string;
      phone: string;
      province: string;
      city: string;
      address: string;
      postal_code: string;
    };
  };

  const zarinEnv = {
    ZARINPAL_MERCHANT_ID: '12345678-1234-1234-1234-123456789012',
    ZARINPAL_SANDBOX: 'true',
    PUBLIC_SITE_URL: 'https://exotech.ir',
  };

  const requestedPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    requestedPayloads.push({ url, body });

    if (url.endsWith('/pg/v4/payment/request.json')) {
      return new Response(
        JSON.stringify({ data: { code: 100, authority: 'A00000000000000000000000000000123456' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/pg/v4/payment/verify.json')) {
      return new Response(
        JSON.stringify({ data: { code: 100, ref_id: 987654321 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  const checkoutResult = await createCheckoutOrder(
    db,
    zarinEnv,
    customer,
    {
      items: [{ productId: 'zp-prod', quantity: 2 }],
      recipientName: 'سارا محمدی',
      recipientPhone: '09120001122',
      province: 'تهران',
      city: 'تهران',
      postalCode: '1111122222',
      address: 'تهران، سعادت‌آباد، پلاک ۵',
    },
    new Request('https://exotech.ir/api/orders/checkout', { method: 'POST' }),
    mockFetch
  );

  assert.equal(checkoutResult.ok, true);
  if (!checkoutResult.ok) return;

  assert.equal(requestedPayloads.length, 1);
  assert.equal(requestedPayloads[0].url, 'https://sandbox.zarinpal.com/pg/v4/payment/request.json');
  assert.equal(requestedPayloads[0].body.currency, 'IRT');
  assert.equal(requestedPayloads[0].body.amount, 9_000_000);
  assert.equal(
    requestedPayloads[0].body.callback_url,
    `https://exotech.ir/api/payment/callback?orderCode=${checkoutResult.order.order_code}`
  );
  assert.equal(
    checkoutResult.paymentUrl,
    'https://sandbox.zarinpal.com/pg/StartPay/A00000000000000000000000000000123456'
  );

  // Callback with Status=OK verifies using server-stored total_toman (9,000,000)
  const cb1 = await handleZarinpalCallback(
    db,
    zarinEnv,
    new URLSearchParams({
      orderCode: checkoutResult.order.order_code,
      Authority: 'A00000000000000000000000000000123456',
      Status: 'OK',
    }),
    mockFetch
  );
  assert.equal(
    cb1.redirectPath,
    `/order-result?status=success&orderCode=${checkoutResult.order.order_code}&refId=987654321`
  );
  assert.equal(requestedPayloads.length, 2);
  assert.equal(requestedPayloads[1].url, 'https://sandbox.zarinpal.com/pg/v4/payment/verify.json');
  assert.equal(requestedPayloads[1].body.amount, 9_000_000);

  // Duplicate callback must NOT call verify.json a second time
  const cb2 = await handleZarinpalCallback(
    db,
    zarinEnv,
    new URLSearchParams({
      orderCode: checkoutResult.order.order_code,
      Authority: 'A00000000000000000000000000000123456',
      Status: 'OK',
    }),
    mockFetch
  );
  assert.equal(cb2.redirectPath, cb1.redirectPath);
  assert.equal(requestedPayloads.length, 2);
});

test('Migration 0008, admin order management (/api/admin/orders), and public tracking (/api/orders/track)', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0007_customers_and_orders.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0008_order_shipping_tracking.sql'));
  // Re-applying 0008 must remain idempotent
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0008_order_shipping_tracking.sql'));

  const env = { ADMIN_SYNC_TOKEN: 'orders-admin-secret' };
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO products (
        id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind('ord-prod-1', 'ssd-nvme', 'حافظه SSD 1TB', 'Samsung', 'حافظه و ارتقا', 6_500_000, 'in_stock', 1, now, now)
    .run();

  // Authenticate a customer and create 2 orders (1 paid, 1 pending)
  const otpRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'trackbuyer@example.com' }),
    }),
    db,
    env
  );
  const { devCode } = (await otpRes.json()) as { devCode: string };
  const verifyRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'trackbuyer@example.com', code: devCode }),
    }),
    db,
    env
  );
  const { sessionToken } = (await verifyRes.json()) as { sessionToken: string };

  const co1 = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': sessionToken,
      },
      body: JSON.stringify({
        items: [{ productId: 'ord-prod-1', quantity: 1 }],
        recipientName: 'محمد کریمی',
        recipientPhone: '09129998877',
        province: 'اصفهان',
        city: 'اصفهان',
        postalCode: '8165432109',
        address: 'خیابان چهارباغ، پلاک ۴۲',
      }),
    }),
    db,
    env
  );
  assert.equal(co1.status, 201);
  const co1Json = (await co1.json()) as {
    order: { id: string; order_code: string };
    authority: string;
  };

  // Complete mock payment for first order so ref_id is assigned and status becomes paid
  const payRes = await handleApiRequest(
    new Request('http://localhost/api/payment/mock-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        orderCode: co1Json.order.order_code,
        authority: co1Json.authority,
        action: 'success',
      }).toString(),
    }),
    db,
    env
  );
  assert.equal(payRes.status, 302);
  const paidRefId = new URL(payRes.headers.get('Location') ?? '').searchParams.get('refId') ?? '';
  assert.ok(paidRefId.length >= 6);

  const co2 = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': sessionToken,
      },
      body: JSON.stringify({
        items: [{ productId: 'ord-prod-1', quantity: 2 }],
        recipientName: 'زهرا حسینی',
        recipientPhone: '09351112233',
        province: 'فارس',
        city: 'شیراز',
        postalCode: '7199911122',
        address: 'بلوار چمران، کوچه ۵',
      }),
    }),
    db,
    env
  );
  assert.equal(co2.status, 201);

  // 1. Unauthenticated requests to admin order endpoints must fail with 401
  const unauthAdminList = await handleApiRequest(
    new Request('http://localhost/api/admin/orders'),
    db,
    env
  );
  assert.equal(unauthAdminList.status, 401);

  const unauthAdminPatch = await handleApiRequest(
    new Request(`http://localhost/api/admin/orders/${encodeURIComponent(co1Json.order.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'packing' }),
    }),
    db,
    env
  );
  assert.equal(unauthAdminPatch.status, 401);

  // 2. Admin GET /api/admin/orders returns counts & search filter matches order_code, name, phone, ref_id
  const listAllRes = await handleApiRequest(
    new Request('http://localhost/api/admin/orders', {
      headers: { 'X-Admin-Sync-Token': 'orders-admin-secret' },
    }),
    db,
    env
  );
  assert.equal(listAllRes.status, 200);
  const listAllJson = (await listAllRes.json()) as {
    items: Array<{ id: string; order_code: string; status: string }>;
    counts: {
      all: number;
      paid: number;
      packing: number;
      shipped: number;
      pending_payment: number;
      failed: number;
    };
  };
  assert.equal(listAllJson.counts.all, 2);
  assert.equal(listAllJson.counts.paid, 1);
  assert.equal(listAllJson.counts.pending_payment, 1);
  assert.equal(listAllJson.items.length, 2);

  const searchByRefRes = await handleApiRequest(
    new Request(`http://localhost/api/admin/orders?status=paid&q=${encodeURIComponent(paidRefId)}`, {
      headers: { 'X-Admin-Sync-Token': 'orders-admin-secret' },
    }),
    db,
    env
  );
  assert.equal(searchByRefRes.status, 200);
  const searchByRefJson = (await searchByRefRes.json()) as { items: Array<{ order_code: string }> };
  assert.equal(searchByRefJson.items.length, 1);
  assert.equal(searchByRefJson.items[0].order_code, co1Json.order.order_code);

  // 3. Admin PATCH /api/admin/orders/:id rejects invalid status and updates packing -> shipped + tracking code
  const invalidStatusRes = await handleApiRequest(
    new Request(`http://localhost/api/admin/orders/${encodeURIComponent(co1Json.order.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'orders-admin-secret',
      },
      body: JSON.stringify({ status: 'bogus_status' }),
    }),
    db,
    env
  );
  assert.equal(invalidStatusRes.status, 400);

  const packRes = await handleApiRequest(
    new Request(`http://localhost/api/admin/orders/${encodeURIComponent(co1Json.order.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'orders-admin-secret',
      },
      body: JSON.stringify({ status: 'packing' }),
    }),
    db,
    env
  );
  assert.equal(packRes.status, 200);
  const packJson = (await packRes.json()) as { item: { status: string } };
  assert.equal(packJson.item.status, 'packing');

  const shipRes = await handleApiRequest(
    new Request(`http://localhost/api/admin/orders/${encodeURIComponent(co1Json.order.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'orders-admin-secret',
      },
      body: JSON.stringify({
        status: 'shipped',
        shipping_tracking_code: '۹۸۷۶۵۴۳۲۱۰۹۸۷۶',
      }),
    }),
    db,
    env
  );
  assert.equal(shipRes.status, 200);
  const shipJson = (await shipRes.json()) as {
    item: { status: string; shipping_tracking_code: string };
  };
  assert.equal(shipJson.item.status, 'shipped');
  assert.equal(shipJson.item.shipping_tracking_code, '98765432109876');

  // Counts reflect packing=0, shipped=1
  const afterShipList = await handleApiRequest(
    new Request('http://localhost/api/admin/orders?status=shipped', {
      headers: { 'X-Admin-Sync-Token': 'orders-admin-secret' },
    }),
    db,
    env
  );
  const afterShipJson = (await afterShipList.json()) as {
    items: Array<{ order_code: string; shipping_tracking_code: string }>;
    counts: { paid: number; packing: number; shipped: number };
  };
  assert.equal(afterShipJson.counts.paid, 0);
  assert.equal(afterShipJson.counts.packing, 0);
  assert.equal(afterShipJson.counts.shipped, 1);
  assert.equal(afterShipJson.items.length, 1);

  // 4. Public GET /api/orders/track requires matching orderCode + phone, handles Persian digits, and strips sensitive address/email
  const badTrackParams = await handleApiRequest(
    new Request('http://localhost/api/orders/track?orderCode=EXO-10001&phone=invalid'),
    db,
    env
  );
  assert.equal(badTrackParams.status, 400);

  const wrongPhoneTrack = await handleApiRequest(
    new Request(
      `http://localhost/api/orders/track?orderCode=${encodeURIComponent(co1Json.order.order_code)}&phone=09120000000`
    ),
    db,
    env
  );
  assert.equal(wrongPhoneTrack.status, 404);

  const okTrackRes = await handleApiRequest(
    new Request(
      `http://localhost/api/orders/track?orderCode=${encodeURIComponent(co1Json.order.order_code.toLowerCase())}&phone=${encodeURIComponent('۰۹۱۲۹۹۹۸۸۷۷')}`
    ),
    db,
    env
  );
  assert.equal(okTrackRes.status, 200);
  assert.equal(okTrackRes.headers.get('Cache-Control'), 'no-store');
  const okTrackJson = (await okTrackRes.json()) as {
    order: Record<string, unknown>;
  };
  assert.equal(okTrackJson.order.order_code, co1Json.order.order_code);
  assert.equal(okTrackJson.order.status, 'shipped');
  assert.equal(okTrackJson.order.shipping_tracking_code, '98765432109876');
  assert.equal(okTrackJson.order.ref_id, paidRefId);
  assert.equal('customer_email' in okTrackJson.order, false);
  assert.equal('address' in okTrackJson.order, false);
  assert.equal('postal_code' in okTrackJson.order, false);
});

test('SEO engine indexes /about, /contact (dynamic storeContact), /warranty in SSR & sitemap, and enforces noindex/robots Disallow on checkout & private routes', async () => {
  const db = createTestDb();
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0006_site_settings.sql'));
  const now = new Date().toISOString();

  await db
    .prepare('INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(
      'store_contact',
      JSON.stringify({
        phone: '021-44556677',
        workingHours: 'شنبه تا پنج‌شنبه ۹ تا ۱۸',
        address: 'تهران، میدان ولیعصر، برج فناوری، طبقه ۴',
        telegramUrl: 'https://t.me/exotech_support_live',
        whatsappUrl: 'https://wa.me/989128887766',
        consultationNote: 'پاسخ‌گویی مستقیم کارشناسان فروش',
      }),
      now
    )
    .run();

  await db
    .prepare('INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(
      'checkout_settings',
      JSON.stringify({
        shippingCostToman: 120000,
        freeShippingThresholdToman: 8000000,
      }),
      now
    )
    .run();

  const env = { PUBLIC_SITE_URL: 'https://exotech.ir' };
  const getTemplateHtml = async () => TEST_HTML_TEMPLATE;

  // 1. Public info pages are SEO-managed, indexable, and contain rich SSR <noscript> + JSON-LD
  for (const infoPath of ['/about', '/contact', '/warranty']) {
    assert.equal(isSeoManagedPath(infoPath), true);
    assert.equal(isPrivateNoIndexPath(infoPath), false);

    const res = await handleSeoRequest({
      request: new Request(`https://exotech.ir${infoPath}`),
      db,
      env,
      getTemplateHtml,
    });
    assert.ok(res);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Robots-Tag'), null);
    const html = await res.text();
    assert.ok(html.includes('<meta name="robots" content="index, follow, max-image-preview:large" />'));
    assert.ok(html.includes(`<link rel="canonical" href="https://exotech.ir${infoPath}" />`));
    assert.ok(html.includes('<noscript><div dir="rtl"'));
    assert.ok(html.includes('"@type":"Organization"'));

    if (infoPath === '/about') {
      assert.ok(html.includes('"@type":"AboutPage"'));
      assert.ok(html.includes('درباره اگزو تک'));
    } else if (infoPath === '/contact') {
      assert.ok(html.includes('"@type":"ContactPage"'));
      assert.ok(html.includes('021-44556677'));
      assert.ok(html.includes('تهران، میدان ولیعصر، برج فناوری، طبقه ۴'));
      assert.ok(html.includes('https://t.me/exotech_support_live'));
      assert.ok(html.includes('https://wa.me/989128887766'));
    } else if (infoPath === '/warranty') {
      assert.ok(html.includes('شرایط گارانتی، تضمین اصالت کالا و نحوه ارسال'));
      assert.ok(html.includes('تضمین اصالت و پلمپ کالا'));
    }
  }

  // 2. sitemap.xml lists /about, /warranty, /contact and excludes private/transactional routes
  const sitemapRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/sitemap.xml'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(sitemapRes);
  const sitemapXml = await sitemapRes.text();
  assert.ok(sitemapXml.includes('<loc>https://exotech.ir/about</loc>'));
  assert.ok(sitemapXml.includes('<loc>https://exotech.ir/warranty</loc>'));
  assert.ok(sitemapXml.includes('<loc>https://exotech.ir/contact</loc>'));
  for (const priv of ['/checkout', '/account', '/order-result', '/payment/mock', '/track-order']) {
    assert.equal(sitemapXml.includes(priv), false);
  }

  // 3. robots.txt blocks private/transactional routes on production domain
  const robotsRes = await handleSeoRequest({
    request: new Request('https://exotech.ir/robots.txt'),
    db,
    env,
    getTemplateHtml,
  });
  assert.ok(robotsRes);
  const robotsTxt = await robotsRes.text();
  for (const priv of ['/checkout', '/account', '/order-result', '/payment/mock', '/track-order']) {
    assert.ok(robotsTxt.includes(`Disallow: ${priv}`));
  }

  // 4. Private/transactional routes receive X-Robots-Tag: noindex, nofollow + meta robots noindex, nofollow
  const wranglerConfig = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'wrangler.json'), 'utf-8')
  ) as { assets?: { run_worker_first?: string[] } };
  const runWorkerFirst = wranglerConfig.assets?.run_worker_first ?? [];

  const mockWorkerEnv = {
    DB: db,
    PUBLIC_SITE_URL: 'https://exotech.ir',
    ASSETS: {
      fetch: async () =>
        new Response(TEST_HTML_TEMPLATE, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    },
  };

  for (const infoPath of ['/about', '/contact', '/warranty']) {
    assert.ok(runWorkerFirst.includes(infoPath));
    const workerInfoRes = await workerHandler.fetch(
      new Request(`https://exotech.ir${infoPath}`),
      mockWorkerEnv
    );
    assert.equal(workerInfoRes.status, 200);
    assert.equal(workerInfoRes.headers.get('X-Robots-Tag'), null);
  }

  for (const privPath of ['/checkout', '/account', '/order-result', '/payment/mock', '/track-order']) {
    assert.ok(runWorkerFirst.includes(privPath));
    assert.equal(isSeoManagedPath(privPath), true);
    assert.equal(isPrivateNoIndexPath(privPath), true);

    const seoRes = await handleSeoRequest({
      request: new Request(`https://exotech.ir${privPath}`),
      db,
      env,
      getTemplateHtml,
    });
    assert.ok(seoRes);
    assert.equal(seoRes.status, 200);
    assert.equal(seoRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    const seoHtml = await seoRes.text();
    assert.ok(seoHtml.includes('<meta name="robots" content="noindex, nofollow" />'));

    const workerRes = await workerHandler.fetch(
      new Request(`https://exotech.ir${privPath}`),
      mockWorkerEnv
    );
    assert.equal(workerRes.status, 200);
    assert.equal(workerRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    const workerHtml = await workerRes.text();
    assert.ok(workerHtml.includes('<meta name="robots" content="noindex, nofollow" />'));
  }
});

test('E2E flow: Email OTP verification, server-side checkout pricing & OOS rejection, mock payment auto-paid, and admin status update', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0006_site_settings.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0007_customers_and_orders.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0008_order_shipping_tracking.sql'));

  const env = { ADMIN_SYNC_TOKEN: 'e2e-admin-secret' };
  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `INSERT INTO products (id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind('e2e-gpu', 'e2e-gpu', 'کارت گرافیک RTX 4060', 'ASUS', 'قطعات اصلی کامپیوتر', 22_000_000, 'in_stock', 1, now, now),
    db
      .prepare(
        `INSERT INTO products (id, slug, name, brand, category, price_toman, stock_status, is_visible, updated_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind('e2e-oos', 'e2e-oos', 'مانیتور ناموجود', 'LG', 'مانیتور', 15_000_000, 'out_of_stock', 1, now, now),
    db
      .prepare('INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(
        'checkout_settings',
        JSON.stringify({ shippingCostToman: 200_000, freeShippingThresholdToman: 30_000_000 }),
        now
      ),
  ]);

  // 1. Request & verify email OTP
  const otpReq = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'e2e@example.com' }),
    }),
    db,
    env
  );
  assert.equal(otpReq.status, 200);
  const { devCode } = (await otpReq.json()) as { devCode: string };
  assert.match(devCode, /^\d{6}$/);

  const otpVerify = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'e2e@example.com', code: devCode }),
    }),
    db,
    env
  );
  assert.equal(otpVerify.status, 200);
  const { sessionToken } = (await otpVerify.json()) as { sessionToken: string };

  // 2. Reject out-of-stock item in checkout
  const oosRes = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': sessionToken,
      },
      body: JSON.stringify({
        items: [{ productId: 'e2e-oos', quantity: 1 }],
        recipientName: 'حسین رضایی',
        recipientPhone: '09123334455',
        province: 'تهران',
        city: 'تهران',
        postalCode: '1234567890',
        address: 'خیابان انقلاب، پلاک ۵',
      }),
    }),
    db,
    env
  );
  assert.equal(oosRes.status, 400);

  // 3. Server-side price calculation (ignores tampered price_toman) + shipping calculation
  const coRes = await handleApiRequest(
    new Request('http://localhost/api/orders/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': sessionToken,
      },
      body: JSON.stringify({
        items: [{ productId: 'e2e-gpu', quantity: 1, price_toman: 500 }],
        recipientName: 'حسین رضایی',
        recipientPhone: '09123334455',
        province: 'تهران',
        city: 'تهران',
        postalCode: '1234567890',
        address: 'خیابان انقلاب، پلاک ۵',
      }),
    }),
    db,
    env
  );
  assert.equal(coRes.status, 201);
  const coJson = (await coRes.json()) as {
    order: { id: string; order_code: string; subtotal_toman: number; shipping_toman: number; total_toman: number; status: string };
    authority: string;
  };
  assert.equal(coJson.order.subtotal_toman, 22_000_000);
  assert.equal(coJson.order.shipping_toman, 200_000);
  assert.equal(coJson.order.total_toman, 22_200_000);
  assert.equal(coJson.order.status, 'pending_payment');

  // 4. Mock payment automatically marks order as paid
  const payRes = await handleApiRequest(
    new Request('http://localhost/api/payment/mock-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        orderCode: coJson.order.order_code,
        authority: coJson.authority,
        action: 'success',
      }).toString(),
    }),
    db,
    env
  );
  assert.equal(payRes.status, 302);

  const myAfterPay = await handleApiRequest(
    new Request('http://localhost/api/orders/my', {
      headers: { 'X-Customer-Session': sessionToken },
    }),
    db,
    env
  );
  const myAfterPayJson = (await myAfterPay.json()) as {
    orders: Array<{ order_code: string; status: string; paid_at: string | null; ref_id: string }>;
  };
  assert.equal(myAfterPayJson.orders[0].status, 'paid');
  assert.ok(myAfterPayJson.orders[0].paid_at);
  assert.ok(myAfterPayJson.orders[0].ref_id.length >= 6);

  // 5. Admin transitions order status from paid -> shipped with tracking code
  const adminPatch = await handleApiRequest(
    new Request(`http://localhost/api/admin/orders/${encodeURIComponent(coJson.order.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Sync-Token': 'e2e-admin-secret',
      },
      body: JSON.stringify({
        status: 'shipped',
        shipping_tracking_code: '554433221100',
      }),
    }),
    db,
    env
  );
  assert.equal(adminPatch.status, 200);
  const adminPatchJson = (await adminPatch.json()) as {
    item: { status: string; shipping_tracking_code: string };
  };
  assert.equal(adminPatchJson.item.status, 'shipped');
  assert.equal(adminPatchJson.item.shipping_tracking_code, '554433221100');
});

test('Migration 0008_customer_passwords_addresses, password auth (/api/auth/*), and address book CRUD (/api/account/addresses)', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0007_customers_and_orders.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0008_customer_passwords_addresses.sql'));
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0008_order_shipping_tracking.sql'));
  // Re-applying must remain idempotent
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0008_customer_passwords_addresses.sql'));

  // Verify schema columns and tables
  const custCols = (await db.prepare('PRAGMA table_info(customers)').all<{ name: string }>()).results.map((c) => c.name);
  assert.ok(custCols.includes('password_hash'));
  assert.ok(custCols.includes('password_salt'));

  const otpCols = (await db.prepare('PRAGMA table_info(customer_otps)').all<{ name: string }>()).results.map((c) => c.name);
  assert.ok(otpCols.includes('purpose'));

  // 1. Login with non-existent email returns exact 404 message
  const notFoundLoginRes = await handleApiRequest(
    new Request('http://localhost/api/auth/login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'Password123!' }),
    }),
    db,
    {}
  );
  assert.equal(notFoundLoginRes.status, 404);
  const notFoundJson = (await notFoundLoginRes.json()) as { error: string };
  assert.equal(notFoundJson.error, 'حسابی با این ایمیل یافت نشد');

  // 2. Request OTP for register & test /api/auth/register
  const regOtpRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'amir@example.com', purpose: 'register' }),
    }),
    db,
    {}
  );
  assert.equal(regOtpRes.status, 200);
  const { devCode: regCode } = (await regOtpRes.json()) as { devCode: string };

  // Short password (< 8) is rejected without consuming OTP
  const shortPassRes = await handleApiRequest(
    new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'amir@example.com',
        code: regCode,
        fullName: 'امیرحسین جابری',
        phone: '۰۹۱۲۳۴۵۶۷۸۹',
        password: '123',
      }),
    }),
    db,
    {}
  );
  assert.equal(shortPassRes.status, 400);

  // Valid registration succeeds (201), stores PBKDF2 hash+salt, never leaks hash/salt
  const registerRes = await handleApiRequest(
    new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'amir@example.com',
        code: regCode,
        fullName: 'امیرحسین جابری',
        phone: '۰۹۱۲۳۴۵۶۷۸۹',
        password: 'MyPassword#2026',
      }),
    }),
    db,
    {}
  );
  assert.equal(registerRes.status, 201);
  assert.ok(registerRes.headers.get('Set-Cookie')?.includes('exo_cust_sid='));
  const regJson = (await registerRes.json()) as {
    sessionToken: string;
    customer: Record<string, unknown>;
  };
  assert.ok(regJson.sessionToken.length >= 32);
  assert.equal(regJson.customer.email, 'amir@example.com');
  assert.equal(regJson.customer.full_name, 'امیرحسین جابری');
  assert.equal(regJson.customer.phone, '09123456789');
  assert.equal(regJson.customer.has_password, true);
  assert.equal('password_hash' in regJson.customer, false);
  assert.equal('password_salt' in regJson.customer, false);

  const dbCust = await db
    .prepare('SELECT password_hash, password_salt FROM customers WHERE email = ?')
    .bind('amir@example.com')
    .first<{ password_hash: string; password_salt: string }>();
  assert.ok(dbCust);
  assert.notEqual(dbCust.password_hash, 'MyPassword#2026');
  assert.equal(dbCust.password_hash.length, 64);
  assert.equal(dbCust.password_salt.length, 32);

  // Duplicate register returns 409
  const dupRegRes = await handleApiRequest(
    new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'amir@example.com',
        code: regCode,
        fullName: 'تکراری',
        phone: '09123456789',
        password: 'AnotherPassword123',
      }),
    }),
    db,
    {}
  );
  assert.equal(dupRegRes.status, 409);

  // 3. Login with wrong password -> 401, correct password -> 200
  const badPassLogin = await handleApiRequest(
    new Request('http://localhost/api/auth/login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'amir@example.com', password: 'WrongPassword123' }),
    }),
    db,
    {}
  );
  assert.equal(badPassLogin.status, 401);

  const okLogin = await handleApiRequest(
    new Request('http://localhost/api/auth/login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'amir@example.com', password: 'MyPassword#2026' }),
    }),
    db,
    {}
  );
  assert.equal(okLogin.status, 200);
  const okLoginJson = (await okLogin.json()) as { sessionToken: string };
  assert.ok(okLoginJson.sessionToken.length >= 32);

  // 4. Change password requires auth, verifies currentPassword, keeps current session & revokes other sessions
  const unauthChangePass = await handleApiRequest(
    new Request('http://localhost/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'MyPassword#2026', newPassword: 'ChangedPass#2026' }),
    }),
    db,
    {}
  );
  assert.equal(unauthChangePass.status, 401);

  const wrongCurrentChange = await handleApiRequest(
    new Request('http://localhost/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': okLoginJson.sessionToken,
      },
      body: JSON.stringify({ currentPassword: 'WrongCurrent', newPassword: 'ChangedPass#2026' }),
    }),
    db,
    {}
  );
  assert.equal(wrongCurrentChange.status, 401);

  const okChange = await handleApiRequest(
    new Request('http://localhost/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': okLoginJson.sessionToken,
      },
      body: JSON.stringify({ currentPassword: 'MyPassword#2026', newPassword: 'ChangedPass#2026' }),
    }),
    db,
    {}
  );
  assert.equal(okChange.status, 200);

  // Earlier session (from register) was revoked, while okLoginJson.sessionToken stays valid
  const revokedSessionMe = await handleApiRequest(
    new Request('http://localhost/api/customer/me', {
      headers: { 'X-Customer-Session': regJson.sessionToken },
    }),
    db,
    {}
  );
  assert.equal(revokedSessionMe.status, 401);

  const keptSessionMe = await handleApiRequest(
    new Request('http://localhost/api/customer/me', {
      headers: { 'X-Customer-Session': okLoginJson.sessionToken },
    }),
    db,
    {}
  );
  assert.equal(keptSessionMe.status, 200);

  // 5. Reset password via OTP
  // Backdate last OTP created_at so cooldown doesn't block in fast test
  await db.prepare('UPDATE customer_otps SET created_at = ? WHERE email = ?').bind('2020-01-01T00:00:00.000Z', 'amir@example.com').run();
  const resetOtpRes = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'amir@example.com', purpose: 'reset_password' }),
    }),
    db,
    {}
  );
  assert.equal(resetOtpRes.status, 200);
  const { devCode: resetCode } = (await resetOtpRes.json()) as { devCode: string };

  const resetRes = await handleApiRequest(
    new Request('http://localhost/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'amir@example.com',
        code: resetCode,
        newPassword: 'ResetFinal#2026',
      }),
    }),
    db,
    {}
  );
  assert.equal(resetRes.status, 200);
  const resetJson = (await resetRes.json()) as { ok: boolean; sessionToken: string };
  assert.equal(resetJson.ok, true);

  // Old password fails, new password works
  const oldAfterReset = await handleApiRequest(
    new Request('http://localhost/api/auth/login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'amir@example.com', password: 'ChangedPass#2026' }),
    }),
    db,
    {}
  );
  assert.equal(oldAfterReset.status, 401);

  const newAfterReset = await handleApiRequest(
    new Request('http://localhost/api/auth/login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'amir@example.com', password: 'ResetFinal#2026' }),
    }),
    db,
    {}
  );
  assert.equal(newAfterReset.status, 200);
  const { sessionToken: activeToken } = (await newAfterReset.json()) as { sessionToken: string };

  // 6. Legacy OTP-only user can set initial password via /api/auth/change-password without currentPassword
  const otpUserReq = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otpuser@example.com' }),
    }),
    db,
    {}
  );
  const { devCode: otpUserCode } = (await otpUserReq.json()) as { devCode: string };
  const otpUserVerify = await handleApiRequest(
    new Request('http://localhost/api/customer/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otpuser@example.com', code: otpUserCode }),
    }),
    db,
    {}
  );
  assert.equal(otpUserVerify.status, 200);
  const { sessionToken: otpUserToken, customer: otpUserCust } = (await otpUserVerify.json()) as {
    sessionToken: string;
    customer: { has_password?: boolean };
  };
  assert.equal(otpUserCust.has_password, false);

  const setFirstPassRes = await handleApiRequest(
    new Request('http://localhost/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': otpUserToken,
      },
      body: JSON.stringify({ newPassword: 'FirstSetPass#2026' }),
    }),
    db,
    {}
  );
  assert.equal(setFirstPassRes.status, 200);
  const setFirstPassJson = (await setFirstPassRes.json()) as { customer: { has_password?: boolean } };
  assert.equal(setFirstPassJson.customer.has_password, true);

  // 7. Customer Address Book CRUD (/api/account/addresses) + ownership isolation
  const unauthAddrGet = await handleApiRequest(new Request('http://localhost/api/account/addresses'), db, {});
  assert.equal(unauthAddrGet.status, 401);

  // Invalid postal code rejected
  const badAddrPost = await handleApiRequest(
    new Request('http://localhost/api/account/addresses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': activeToken,
      },
      body: JSON.stringify({
        title: 'خانه',
        recipient_name: 'امیرحسین جابری',
        recipient_phone: '09123456789',
        province: 'تهران',
        city: 'تهران',
        address: 'خیابان ولیعصر، کوچه اول، پلاک ۱۲',
        postal_code: '123',
      }),
    }),
    db,
    {}
  );
  assert.equal(badAddrPost.status, 400);

  // First valid address automatically becomes default
  const addr1Res = await handleApiRequest(
    new Request('http://localhost/api/account/addresses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': activeToken,
      },
      body: JSON.stringify({
        title: 'منزل',
        recipient_name: 'امیرحسین جابری',
        recipient_phone: '۰۹۱۲۳۴۵۶۷۸۹',
        province: 'تهران',
        city: 'تهران',
        address: 'خیابان ولیعصر، کوچه اول، پلاک ۱۲',
        postal_code: '۱۲۳۴۵۶۷۸۹۰',
      }),
    }),
    db,
    {}
  );
  assert.equal(addr1Res.status, 201);
  const addr1Json = (await addr1Res.json()) as {
    item: { id: string; is_default: boolean; recipient_phone: string; postal_code: string };
  };
  assert.equal(addr1Json.item.is_default, true);
  assert.equal(addr1Json.item.recipient_phone, '09123456789');
  assert.equal(addr1Json.item.postal_code, '1234567890');

  // Second address with is_default: true demotes the first
  const addr2Res = await handleApiRequest(
    new Request('http://localhost/api/account/addresses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': activeToken,
      },
      body: JSON.stringify({
        title: 'محل کار',
        recipientName: 'امیر جابری',
        recipientPhone: '09351112233',
        province: 'البرز',
        city: 'کرج',
        address: 'بلوار طالقانی، ساختمان فناوری، واحد ۴',
        postalCode: '3144455566',
        isDefault: true,
      }),
    }),
    db,
    {}
  );
  assert.equal(addr2Res.status, 201);
  const addr2Json = (await addr2Res.json()) as { item: { id: string; is_default: boolean } };
  assert.equal(addr2Json.item.is_default, true);

  const listAddrRes = await handleApiRequest(
    new Request('http://localhost/api/account/addresses', {
      headers: { 'X-Customer-Session': activeToken },
    }),
    db,
    {}
  );
  assert.equal(listAddrRes.status, 200);
  const listAddrJson = (await listAddrRes.json()) as {
    items: Array<{ id: string; is_default: boolean }>;
  };
  assert.equal(listAddrJson.items.length, 2);
  assert.equal(listAddrJson.items[0].id, addr2Json.item.id);
  assert.equal(listAddrJson.items[0].is_default, true);
  assert.equal(listAddrJson.items[1].id, addr1Json.item.id);
  assert.equal(listAddrJson.items[1].is_default, false);

  // Other customer cannot update or delete amir's address (returns 404)
  const otherPutRes = await handleApiRequest(
    new Request(`http://localhost/api/account/addresses/${encodeURIComponent(addr1Json.item.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': otpUserToken,
      },
      body: JSON.stringify({ title: 'هک' }),
    }),
    db,
    {}
  );
  assert.equal(otherPutRes.status, 404);

  const otherDelRes = await handleApiRequest(
    new Request(`http://localhost/api/account/addresses/${encodeURIComponent(addr1Json.item.id)}`, {
      method: 'DELETE',
      headers: { 'X-Customer-Session': otpUserToken },
    }),
    db,
    {}
  );
  assert.equal(otherDelRes.status, 404);

  // Update first address
  const updateAddrRes = await handleApiRequest(
    new Request(`http://localhost/api/account/addresses/${encodeURIComponent(addr1Json.item.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Customer-Session': activeToken,
      },
      body: JSON.stringify({ title: 'منزل جدید', city: 'ری' }),
    }),
    db,
    {}
  );
  assert.equal(updateAddrRes.status, 200);
  const updateAddrJson = (await updateAddrRes.json()) as { item: { title: string; city: string } };
  assert.equal(updateAddrJson.item.title, 'منزل جدید');
  assert.equal(updateAddrJson.item.city, 'ری');

  // Deleting default address (addr2) promotes addr1 back to default
  const delDefaultRes = await handleApiRequest(
    new Request(`http://localhost/api/account/addresses/${encodeURIComponent(addr2Json.item.id)}`, {
      method: 'DELETE',
      headers: { 'X-Customer-Session': activeToken },
    }),
    db,
    {}
  );
  assert.equal(delDefaultRes.status, 200);

  const afterDelList = await handleApiRequest(
    new Request('http://localhost/api/account/addresses', {
      headers: { 'X-Customer-Session': activeToken },
    }),
    db,
    {}
  );
  const afterDelJson = (await afterDelList.json()) as {
    items: Array<{ id: string; is_default: boolean }>;
  };
  assert.equal(afterDelJson.items.length, 1);
  assert.equal(afterDelJson.items[0].id, addr1Json.item.id);
  assert.equal(afterDelJson.items[0].is_default, true);
});

test('schema-compat upgrades partial 0007 DB without migration 0008_customer_passwords_addresses', async () => {
  const db = new LocalD1Database(':memory:');
  db.applyMigration(MIGRATION_PATH);
  db.applyMigration(path.resolve(process.cwd(), 'migrations/0007_customers_and_orders.sql'));

  const res = await handleApiRequest(
    new Request('http://localhost/api/auth/login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'compat@example.com', password: 'Password123!' }),
    }),
    db,
    {}
  );
  assert.equal(res.status, 404);

  const custCols = (await db.prepare('PRAGMA table_info(customers)').all<{ name: string }>()).results.map((c) => c.name);
  assert.ok(custCols.includes('password_hash'));
  assert.ok(custCols.includes('password_salt'));

  const otpCols = (await db.prepare('PRAGMA table_info(customer_otps)').all<{ name: string }>()).results.map((c) => c.name);
  assert.ok(otpCols.includes('purpose'));

  const addrTable = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'customer_addresses'")
    .first<{ name: string }>();
  assert.equal(addrTable?.name, 'customer_addresses');
});








