import type { D1DatabaseLike } from './db-types';

const ensuredDbs = new WeakSet<D1DatabaseLike>();

/**
 * Ensures Phase 2 product columns and product_images table exist even on
 * test databases or local DBs where only earlier migrations were applied.
 */
export async function ensureProductPhase2Schema(db: D1DatabaseLike): Promise<void> {
  if (ensuredDbs.has(db)) {
    return;
  }

  let hasAllColumns = false;
  try {
    await db
      .prepare('SELECT seo_title, seo_description, image_alt, digikala_synced_at FROM products LIMIT 0')
      .all();
    hasAllColumns = true;
  } catch {
    hasAllColumns = false;
  }

  if (!hasAllColumns) {
    const tableInfo = await db.prepare('PRAGMA table_info(products)').all<{ name: string }>();
    const existingCols = new Set(tableInfo.results.map((c) => c.name));

    const missingStatements: Array<{ col: string; sql: string }> = [
      { col: 'seo_title', sql: "ALTER TABLE products ADD COLUMN seo_title TEXT DEFAULT ''" },
      { col: 'seo_description', sql: "ALTER TABLE products ADD COLUMN seo_description TEXT DEFAULT ''" },
      { col: 'image_alt', sql: "ALTER TABLE products ADD COLUMN image_alt TEXT DEFAULT ''" },
      { col: 'digikala_synced_at', sql: "ALTER TABLE products ADD COLUMN digikala_synced_at TEXT DEFAULT ''" },
    ];

    for (const item of missingStatements) {
      if (!existingCols.has(item.col)) {
        await db.prepare(item.sql).run();
      }
    }
  }

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS product_images (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'image/webp',
        data_base64 TEXT NOT NULL,
        alt_text TEXT DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      'CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON product_images(product_id, sort_order ASC, created_at ASC)'
    )
    .run();

  ensuredDbs.add(db);
}

const ensuredSettingsDbs = new WeakSet<D1DatabaseLike>();

/**
 * Ensures app_meta table and updated_at column exist for site settings,
 * even on test databases where migration 0004/0006 were not explicitly applied.
 */
export async function ensureSiteSettingsSchema(db: D1DatabaseLike): Promise<void> {
  if (ensuredSettingsDbs.has(db)) {
    return;
  }

  let hasUpdatedAt = false;
  try {
    await db.prepare('SELECT key, value, updated_at FROM app_meta LIMIT 0').all();
    hasUpdatedAt = true;
  } catch {
    hasUpdatedAt = false;
  }

  if (!hasUpdatedAt) {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )`
      )
      .run();

    const tableInfo = await db.prepare('PRAGMA table_info(app_meta)').all<{ name: string }>();
    const existingCols = new Set(tableInfo.results.map((c) => c.name));
    if (!existingCols.has('updated_at')) {
      await db.prepare("ALTER TABLE app_meta ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''").run();
    }
  }

  ensuredSettingsDbs.add(db);
}

const ensuredOrdersDbs = new WeakSet<D1DatabaseLike>();

/**
 * Ensures customer auth, session, sequence, and orders tables exist even on
 * test databases where only earlier migrations were applied.
 */
export async function ensureCustomerAndOrderSchema(db: D1DatabaseLike): Promise<void> {
  if (ensuredOrdersDbs.has(db)) {
    return;
  }

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        province TEXT DEFAULT '',
        city TEXT DEFAULT '',
        address TEXT DEFAULT '',
        postal_code TEXT DEFAULT '',
        password_hash TEXT DEFAULT NULL,
        password_salt TEXT DEFAULT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    )
    .run();

  const customersTableInfo = await db.prepare('PRAGMA table_info(customers)').all<{ name: string }>();
  const existingCustomerCols = new Set(customersTableInfo.results.map((c) => c.name));
  if (!existingCustomerCols.has('password_hash')) {
    await db.prepare('ALTER TABLE customers ADD COLUMN password_hash TEXT DEFAULT NULL').run();
  }
  if (!existingCustomerCols.has('password_salt')) {
    await db.prepare('ALTER TABLE customers ADD COLUMN password_salt TEXT DEFAULT NULL').run();
  }

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS customer_otps (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        purpose TEXT DEFAULT 'login',
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        used_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL
      )`
    )
    .run();

  const otpsTableInfo = await db.prepare('PRAGMA table_info(customer_otps)').all<{ name: string }>();
  const existingOtpCols = new Set(otpsTableInfo.results.map((c) => c.name));
  if (!existingOtpCols.has('purpose')) {
    await db.prepare("ALTER TABLE customer_otps ADD COLUMN purpose TEXT DEFAULT 'login'").run();
  }

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_customer_otps_email_created ON customer_otps(email, created_at DESC)')
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS customer_addresses (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        recipient_name TEXT NOT NULL,
        recipient_phone TEXT NOT NULL,
        province TEXT NOT NULL,
        city TEXT NOT NULL,
        address TEXT NOT NULL,
        postal_code TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      'CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id ON customer_addresses(customer_id, is_default DESC, updated_at DESC)'
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS customer_sessions (
        token_hash TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )`
    )
    .run();

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_customer_sessions_customer_id ON customer_sessions(customer_id)')
    .run();

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_customer_sessions_expires_at ON customer_sessions(expires_at)')
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS order_sequences (
        seq INTEGER PRIMARY KEY AUTOINCREMENT
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        order_code TEXT NOT NULL UNIQUE,
        customer_id TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        recipient_phone TEXT NOT NULL,
        province TEXT NOT NULL,
        city TEXT NOT NULL,
        address TEXT NOT NULL,
        postal_code TEXT NOT NULL,
        notes TEXT DEFAULT '',
        items_json TEXT NOT NULL,
        subtotal_toman INTEGER NOT NULL,
        shipping_toman INTEGER NOT NULL,
        total_toman INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_payment',
        gateway_provider TEXT NOT NULL DEFAULT 'mock',
        authority TEXT DEFAULT '',
        ref_id TEXT DEFAULT '',
        shipping_tracking_code TEXT DEFAULT '',
        paid_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    )
    .run();

  const ordersTableInfo = await db.prepare('PRAGMA table_info(orders)').all<{ name: string }>();
  const existingOrderCols = new Set(ordersTableInfo.results.map((c) => c.name));
  if (!existingOrderCols.has('shipping_tracking_code')) {
    await db.prepare("ALTER TABLE orders ADD COLUMN shipping_tracking_code TEXT DEFAULT ''").run();
  }

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_id, created_at DESC)')
    .run();

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_orders_order_code ON orders(order_code)')
    .run();

  ensuredOrdersDbs.add(db);
}

