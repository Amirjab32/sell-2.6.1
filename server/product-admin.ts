import type {
  AdminProduct,
  AdminProductFilter,
  AdminProductsResponse,
  ProductSpec,
  StockStatus,
} from '../src/types/catalog';
import type { D1DatabaseLike } from './db-types';
import { extractDigikalaProductId } from './digikala';
import { cleanupOrphanedProductImages, listProductImages } from './media';
import { ensureProductPhase2Schema } from './schema-compat';

interface RawAdminProductRow {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  category: string;
  image_url: string | null;
  gallery_images_json: string | null;
  specs_json: string | null;
  description: string | null;
  seo_title: string | null;
  seo_description: string | null;
  image_alt: string | null;
  digikala_synced_at: string | null;
  price_toman: number;
  stock_status: string;
  warranty: string | null;
  is_featured: number;
  is_visible: number;
  source_url: string | null;
  updated_at: string;
  created_at: string;
}

const ADMIN_PRODUCT_COLUMNS =
  'id, slug, name, brand, category, image_url, gallery_images_json, specs_json, description, seo_title, seo_description, image_alt, digikala_synced_at, price_toman, stock_status, warranty, is_featured, is_visible, source_url, updated_at, created_at';

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.trim());
  } catch {
    return [];
  }
}

function normalizeSpecs(raw: string | null | undefined): ProductSpec[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const rec = item as { label?: unknown; key?: unknown; value?: unknown; group?: unknown };
        const label = String(rec.label ?? rec.key ?? '').trim();
        const value = String(rec.value ?? '').trim();
        const group = typeof rec.group === 'string' ? rec.group.trim() : '';
        return group ? { label, value, group } : { label, value };
      })
      .filter((item) => item.label.length > 0 && item.value.length > 0);
  } catch {
    return [];
  }
}

function normalizeStockStatus(raw: string | null | undefined): StockStatus {
  if (raw === 'in_stock' || raw === 'out_of_stock' || raw === 'call') {
    return raw;
  }
  return 'in_stock';
}

export function mapRowToAdminProduct(row: RawAdminProductRow): AdminProduct {
  const dkpId = extractDigikalaProductId(row.source_url);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    brand: row.brand ?? '',
    category: row.category,
    image_url: row.image_url ?? '',
    gallery_images: parseStringArray(row.gallery_images_json),
    specs: normalizeSpecs(row.specs_json),
    description: row.description ?? '',
    seo_title: row.seo_title ?? '',
    seo_description: row.seo_description ?? '',
    image_alt: row.image_alt ?? '',
    price_toman: Number.isFinite(Number(row.price_toman)) ? Number(row.price_toman) : 0,
    stock_status: normalizeStockStatus(row.stock_status),
    warranty: row.warranty ?? '',
    is_featured: Boolean(row.is_featured),
    is_visible: Boolean(row.is_visible),
    digikala_synced_at: row.digikala_synced_at ?? '',
    has_digikala_source: Boolean(dkpId),
    dkp_id: dkpId,
    updated_at: row.updated_at,
    created_at: row.created_at,
  };
}

function isMissingGallery(product: AdminProduct): boolean {
  const unique = new Set<string>();
  if (product.image_url.trim()) unique.add(product.image_url.trim());
  for (const img of product.gallery_images) {
    if (img.trim()) unique.add(img.trim());
  }
  return unique.size <= 1;
}

function isMissingSeo(product: AdminProduct): boolean {
  return !product.seo_title.trim() || !product.seo_description.trim() || !product.description.trim();
}

export async function listAdminProducts(
  db: D1DatabaseLike,
  params: { q?: string; filter?: AdminProductFilter }
): Promise<AdminProductsResponse> {
  await ensureProductPhase2Schema(db);

  const res = await db
    .prepare(`SELECT ${ADMIN_PRODUCT_COLUMNS} FROM products ORDER BY updated_at DESC, created_at DESC`)
    .all<RawAdminProductRow>();

  const allItems = res.results.map(mapRowToAdminProduct);

  const counts = {
    all: allItems.length,
    featured: allItems.filter((p) => p.is_featured).length,
    no_gallery: allItems.filter(isMissingGallery).length,
    no_seo: allItems.filter(isMissingSeo).length,
    hidden: allItems.filter((p) => !p.is_visible).length,
  };

  const q = (params.q ?? '').trim().toLowerCase();
  const filter = params.filter ?? 'all';

  const filtered = allItems.filter((item) => {
    if (filter === 'featured' && !item.is_featured) return false;
    if (filter === 'no_gallery' && !isMissingGallery(item)) return false;
    if (filter === 'no_seo' && !isMissingSeo(item)) return false;
    if (filter === 'hidden' && item.is_visible) return false;

    if (q) {
      const hay = `${item.name} ${item.brand} ${item.category} ${item.slug} ${item.dkp_id ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return {
    items: filtered,
    counts,
  };
}

export async function getAdminProductDetail(
  db: D1DatabaseLike,
  productId: string
): Promise<{ item: AdminProduct; uploadedImages: Awaited<ReturnType<typeof listProductImages>> } | null> {
  await ensureProductPhase2Schema(db);

  const row = await db
    .prepare(`SELECT ${ADMIN_PRODUCT_COLUMNS} FROM products WHERE id = ? LIMIT 1`)
    .bind(productId)
    .first<RawAdminProductRow>();

  if (!row) return null;

  const uploadedImages = await listProductImages(db, productId);
  return {
    item: mapRowToAdminProduct(row),
    uploadedImages,
  };
}

export interface AdminProductUpdateInput {
  name?: unknown;
  slug?: unknown;
  brand?: unknown;
  category?: unknown;
  warranty?: unknown;
  is_featured?: unknown;
  is_visible?: unknown;
  seo_title?: unknown;
  seo_description?: unknown;
  image_alt?: unknown;
  description?: unknown;
  specs?: unknown;
  image_url?: unknown;
  gallery_images?: unknown;
}

function sanitizeSlugInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\u0600-\u06FF_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function validateImageEntry(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}

export async function updateAdminProduct(
  db: D1DatabaseLike,
  productId: string,
  input: AdminProductUpdateInput
): Promise<{ ok: true; item: AdminProduct } | { ok: false; status: number; error: string }> {
  await ensureProductPhase2Schema(db);

  const existing = await db
    .prepare(`SELECT ${ADMIN_PRODUCT_COLUMNS} FROM products WHERE id = ? LIMIT 1`)
    .bind(productId)
    .first<RawAdminProductRow>();

  if (!existing) {
    return { ok: false, status: 404, error: 'محصول مورد نظر یافت نشد.' };
  }

  const nextName =
    input.name !== undefined
      ? typeof input.name === 'string' && input.name.trim()
        ? input.name.trim().slice(0, 240)
        : ''
      : existing.name;

  if (!nextName) {
    return { ok: false, status: 400, error: 'نام محصول نمی‌تواند خالی باشد.' };
  }

  let nextSlug = existing.slug;
  if (input.slug !== undefined) {
    if (typeof input.slug !== 'string' || !input.slug.trim()) {
      return { ok: false, status: 400, error: 'اسلاگ (نشانی یکتا) نمی‌تواند خالی باشد.' };
    }
    const normalizedSlug = sanitizeSlugInput(input.slug);
    if (!normalizedSlug) {
      return { ok: false, status: 400, error: 'اسلاگ واردشده معتبر نیست.' };
    }
    if (normalizedSlug !== existing.slug) {
      const collision = await db
        .prepare('SELECT id FROM products WHERE slug = ? AND id != ? LIMIT 1')
        .bind(normalizedSlug, productId)
        .first<{ id: string }>();
      if (collision) {
        return {
          ok: false,
          status: 409,
          error: 'این اسلاگ قبلاً برای محصول دیگری ثبت شده است. لطفاً اسلاگ یکتایی انتخاب کنید.',
        };
      }
    }
    nextSlug = normalizedSlug;
  }

  const nextBrand =
    input.brand !== undefined
      ? typeof input.brand === 'string'
        ? input.brand.trim().slice(0, 120)
        : ''
      : (existing.brand ?? '');

  const nextCategory =
    input.category !== undefined
      ? typeof input.category === 'string' && input.category.trim()
        ? input.category.trim().slice(0, 120)
        : existing.category
      : existing.category;

  const nextWarranty =
    input.warranty !== undefined
      ? typeof input.warranty === 'string'
        ? input.warranty.trim().slice(0, 180)
        : ''
      : (existing.warranty ?? '');

  const nextIsFeatured =
    input.is_featured !== undefined
      ? input.is_featured === true || input.is_featured === 1
        ? 1
        : 0
      : existing.is_featured;

  const nextIsVisible =
    input.is_visible !== undefined
      ? input.is_visible === false || input.is_visible === 0
        ? 0
        : 1
      : existing.is_visible;

  const nextSeoTitle =
    input.seo_title !== undefined
      ? typeof input.seo_title === 'string'
        ? input.seo_title.trim().slice(0, 200)
        : ''
      : (existing.seo_title ?? '');

  const nextSeoDescription =
    input.seo_description !== undefined
      ? typeof input.seo_description === 'string'
        ? input.seo_description.trim().slice(0, 400)
        : ''
      : (existing.seo_description ?? '');

  const nextImageAlt =
    input.image_alt !== undefined
      ? typeof input.image_alt === 'string'
        ? input.image_alt.trim().slice(0, 200)
        : ''
      : (existing.image_alt ?? '');

  const nextDescription =
    input.description !== undefined
      ? typeof input.description === 'string'
        ? input.description.trim()
        : ''
      : (existing.description ?? '');

  let nextSpecsJson = existing.specs_json ?? '[]';
  if (input.specs !== undefined) {
    if (!Array.isArray(input.specs)) {
      return { ok: false, status: 400, error: 'ساختار مشخصات فنی نامعتبر است.' };
    }
    const cleanSpecs: ProductSpec[] = input.specs
      .filter((s) => s && typeof s === 'object')
      .map((s) => {
        const rec = s as { label?: unknown; value?: unknown; group?: unknown };
        const label = typeof rec.label === 'string' ? rec.label.trim().slice(0, 140) : '';
        const value = typeof rec.value === 'string' ? rec.value.trim().slice(0, 500) : '';
        const group = typeof rec.group === 'string' ? rec.group.trim().slice(0, 120) : '';
        return group ? { label, value, group } : { label, value };
      })
      .filter((s) => s.label.length > 0 && s.value.length > 0);
    nextSpecsJson = JSON.stringify(cleanSpecs);
  }

  let nextGallery = parseStringArray(existing.gallery_images_json);
  if (input.gallery_images !== undefined) {
    if (!Array.isArray(input.gallery_images)) {
      return { ok: false, status: 400, error: 'آرایه تصاویر گالری نامعتبر است.' };
    }
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const rawEntry of input.gallery_images) {
      if (typeof rawEntry !== 'string') continue;
      const trimmed = rawEntry.trim();
      if (validateImageEntry(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        cleaned.push(trimmed);
      }
    }
    nextGallery = cleaned;
  }

  let nextImageUrl = (existing.image_url ?? '').trim();
  if (input.image_url !== undefined) {
    const incoming = typeof input.image_url === 'string' ? input.image_url.trim() : '';
    if (!incoming) {
      nextImageUrl = nextGallery[0] ?? '';
    } else if (!validateImageEntry(incoming)) {
      return { ok: false, status: 400, error: 'نشانی تصویر اصلی نامعتبر است.' };
    } else {
      nextImageUrl = incoming;
    }
  } else if (nextImageUrl && input.gallery_images !== undefined && !nextGallery.includes(nextImageUrl)) {
    nextImageUrl = nextGallery[0] ?? '';
  }

  const now = new Date().toISOString();

  // Safety Lock: NEVER touch price_toman, stock_status, reference_price_toman, margin_percent, or manual_price_lock
  await db
    .prepare(
      `UPDATE products SET
        name = ?,
        slug = ?,
        brand = ?,
        category = ?,
        warranty = ?,
        is_featured = ?,
        is_visible = ?,
        seo_title = ?,
        seo_description = ?,
        image_alt = ?,
        description = ?,
        specs_json = ?,
        image_url = ?,
        gallery_images_json = ?,
        updated_at = ?
      WHERE id = ?`
    )
    .bind(
      nextName,
      nextSlug,
      nextBrand,
      nextCategory,
      nextWarranty,
      nextIsFeatured,
      nextIsVisible,
      nextSeoTitle,
      nextSeoDescription,
      nextImageAlt,
      nextDescription,
      nextSpecsJson,
      nextImageUrl,
      JSON.stringify(nextGallery),
      now,
      productId
    )
    .run();

  // Remove any custom uploaded images in product_images that are no longer referenced
  await cleanupOrphanedProductImages(db, productId, [nextImageUrl, ...nextGallery].filter(Boolean));

  const updated = await db
    .prepare(`SELECT ${ADMIN_PRODUCT_COLUMNS} FROM products WHERE id = ? LIMIT 1`)
    .bind(productId)
    .first<RawAdminProductRow>();

  if (!updated) {
    return { ok: false, status: 500, error: 'خطا در خواندن محصول بروزرسانی‌شده.' };
  }

  return { ok: true, item: mapRowToAdminProduct(updated) };
}

function parseFlagBoolean(raw: unknown): number | null {
  if (raw === true || raw === 1) return 1;
  if (raw === false || raw === 0) return 0;
  return null;
}

export async function updateAdminProductFlags(
  db: D1DatabaseLike,
  productId: string,
  input: { is_featured?: unknown; is_visible?: unknown }
): Promise<{ ok: true; item: AdminProduct } | { ok: false; status: number; error: string }> {
  await ensureProductPhase2Schema(db);

  const hasFeatured = input.is_featured !== undefined;
  const hasVisible = input.is_visible !== undefined;

  if (!hasFeatured && !hasVisible) {
    return { ok: false, status: 400, error: 'حداقل یکی از وضعیت‌های ویژه یا نمایش باید ارسال شود.' };
  }

  const parsedFeatured = hasFeatured ? parseFlagBoolean(input.is_featured) : null;
  if (hasFeatured && parsedFeatured === null) {
    return { ok: false, status: 400, error: 'مقدار وضعیت محصول ویژه نامعتبر است.' };
  }

  const parsedVisible = hasVisible ? parseFlagBoolean(input.is_visible) : null;
  if (hasVisible && parsedVisible === null) {
    return { ok: false, status: 400, error: 'مقدار وضعیت نمایش محصول نامعتبر است.' };
  }

  const existing = await db
    .prepare(`SELECT ${ADMIN_PRODUCT_COLUMNS} FROM products WHERE id = ? LIMIT 1`)
    .bind(productId)
    .first<RawAdminProductRow>();

  if (!existing) {
    return { ok: false, status: 404, error: 'محصول مورد نظر یافت نشد.' };
  }

  const nextIsFeatured = parsedFeatured !== null ? parsedFeatured : existing.is_featured;
  const nextIsVisible = parsedVisible !== null ? parsedVisible : existing.is_visible;
  const now = new Date().toISOString();

  await db
    .prepare('UPDATE products SET is_featured = ?, is_visible = ?, updated_at = ? WHERE id = ?')
    .bind(nextIsFeatured, nextIsVisible, now, productId)
    .run();

  const updated = await db
    .prepare(`SELECT ${ADMIN_PRODUCT_COLUMNS} FROM products WHERE id = ? LIMIT 1`)
    .bind(productId)
    .first<RawAdminProductRow>();

  if (!updated) {
    return { ok: false, status: 500, error: 'خطا در خواندن محصول بروزرسانی‌شده.' };
  }

  return { ok: true, item: mapRowToAdminProduct(updated) };
}
