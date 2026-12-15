import type { AdminProductImage } from '../src/types/catalog';
import type { D1DatabaseLike } from './db-types';
import { ensureProductPhase2Schema } from './schema-compat';

export const MAX_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = new Set(['image/webp']);
const PRODUCT_IMAGE_PREFIX = '/api/products/image/';

interface RawProductImageRow {
  id: string;
  product_id: string;
  mime_type: string;
  data_base64?: string;
  alt_text: string | null;
  sort_order: number;
  created_at: string;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.trim());
  } catch {
    return [];
  }
}

export function extractUploadedImageIdFromUrl(url: string): string | null {
  const trimmed = url.trim();
  const idx = trimmed.indexOf(PRODUCT_IMAGE_PREFIX);
  if (idx === -1) return null;
  const afterPrefix = trimmed.slice(idx + PRODUCT_IMAGE_PREFIX.length);
  const idPart = afterPrefix.split(/[?#]/)[0]?.trim();
  if (!idPart) return null;
  try {
    return decodeURIComponent(idPart);
  } catch {
    return idPart;
  }
}

export async function getProductImageBinary(
  db: D1DatabaseLike,
  imageId: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  await ensureProductPhase2Schema(db);
  const row = await db
    .prepare('SELECT mime_type, data_base64 FROM product_images WHERE id = ? LIMIT 1')
    .bind(imageId)
    .first<{ mime_type: string; data_base64: string }>();

  if (!row || !row.data_base64) {
    return null;
  }

  let pureBase64 = row.data_base64.trim();
  let mimeType = (row.mime_type || 'image/webp').trim().toLowerCase();

  const dataUriMatch = pureBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i);
  if (dataUriMatch) {
    mimeType = dataUriMatch[1].toLowerCase();
    pureBase64 = dataUriMatch[2];
  }

  try {
    const bytes = decodeBase64ToBytes(pureBase64);
    if (bytes.length === 0) return null;
    return { bytes, mimeType };
  } catch {
    return null;
  }
}

export async function listProductImages(
  db: D1DatabaseLike,
  productId: string
): Promise<AdminProductImage[]> {
  await ensureProductPhase2Schema(db);
  const res = await db
    .prepare(
      'SELECT id, product_id, mime_type, alt_text, sort_order, created_at FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, created_at ASC'
    )
    .bind(productId)
    .all<RawProductImageRow>();

  return res.results.map((r) => ({
    id: r.id,
    product_id: r.product_id,
    mime_type: r.mime_type || 'image/webp',
    alt_text: r.alt_text ?? '',
    sort_order: Number(r.sort_order ?? 0),
    url: `${PRODUCT_IMAGE_PREFIX}${encodeURIComponent(r.id)}`,
    created_at: r.created_at,
  }));
}

export interface UploadProductImageInput {
  dataUrl?: unknown;
  dataBase64?: unknown;
  mimeType?: unknown;
  altText?: unknown;
  setAsPrimary?: unknown;
  bytes?: Uint8Array;
}

export async function uploadProductImage(
  db: D1DatabaseLike,
  productId: string,
  input: UploadProductImageInput
): Promise<
  | {
      ok: true;
      image: AdminProductImage;
      image_url: string;
      gallery_images: string[];
    }
  | { ok: false; status: number; error: string }
> {
  await ensureProductPhase2Schema(db);

  const product = await db
    .prepare('SELECT id, image_url, gallery_images_json FROM products WHERE id = ? LIMIT 1')
    .bind(productId)
    .first<{ id: string; image_url: string | null; gallery_images_json: string | null }>();

  if (!product) {
    return { ok: false, status: 404, error: 'محصول مورد نظر یافت نشد.' };
  }

  let mimeType = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : '';
  let pureBase64 = '';
  let rawBytes: Uint8Array;

  if (input.bytes instanceof Uint8Array) {
    rawBytes = input.bytes;
    pureBase64 = encodeBytesToBase64(rawBytes);
  } else {
    const rawDataStr =
      typeof input.dataUrl === 'string' && input.dataUrl.trim()
        ? input.dataUrl.trim()
        : typeof input.dataBase64 === 'string' && input.dataBase64.trim()
          ? input.dataBase64.trim()
          : '';

    if (!rawDataStr) {
      return { ok: false, status: 400, error: 'داده‌های تصویر ارسال نشده است.' };
    }

    const dataUriMatch = rawDataStr.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (dataUriMatch) {
      mimeType = dataUriMatch[1].trim().toLowerCase();
      pureBase64 = dataUriMatch[2].replace(/\s+/g, '');
    } else {
      pureBase64 = rawDataStr.replace(/\s+/g, '');
    }

    if (!/^[A-Za-z0-9+/=]+$/.test(pureBase64)) {
      return { ok: false, status: 400, error: 'فرمت Base64 تصویر نامعتبر است.' };
    }

    try {
      rawBytes = decodeBase64ToBytes(pureBase64);
    } catch {
      return { ok: false, status: 400, error: 'امکان رمزگشایی فایل تصویر وجود ندارد.' };
    }
  }

  if (!ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      status: 400,
      error: 'فقط تصاویر بهینه‌شده با فرمت WebP (image/webp) مجاز هستند.',
    };
  }

  if (rawBytes.length === 0) {
    return { ok: false, status: 400, error: 'فایل تصویر خالی است.' };
  }

  if (rawBytes.length > MAX_PRODUCT_IMAGE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'حجم تصویر بیش از سقف مجاز (۲ مگابایت) است.',
    };
  }

  // Verify WebP RIFF/WEBP container magic bytes when larger than 12 bytes
  if (rawBytes.length >= 12) {
    const riff = String.fromCharCode(rawBytes[0], rawBytes[1], rawBytes[2], rawBytes[3]);
    const webp = String.fromCharCode(rawBytes[8], rawBytes[9], rawBytes[10], rawBytes[11]);
    if (riff !== 'RIFF' || webp !== 'WEBP') {
      return {
        ok: false,
        status: 400,
        error: 'فایل ارسالی یک تصویر WebP معتبر نیست.',
      };
    }
  }

  const maxSortRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS maxSort FROM product_images WHERE product_id = ?')
    .bind(productId)
    .first<{ maxSort: number }>();

  const sortOrder = Number(maxSortRow?.maxSort ?? -1) + 1;
  const imageId = `img-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const altText = typeof input.altText === 'string' ? input.altText.trim().slice(0, 200) : '';

  await db
    .prepare(
      `INSERT INTO product_images (
        id, product_id, mime_type, data_base64, alt_text, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(imageId, productId, mimeType, pureBase64, altText, sortOrder, now)
    .run();

  const publicImagePath = `${PRODUCT_IMAGE_PREFIX}${encodeURIComponent(imageId)}`;
  const existingGallery = parseJsonStringArray(product.gallery_images_json);
  const setAsPrimary = input.setAsPrimary === true || !(product.image_url ?? '').trim();

  const nextGallery = setAsPrimary
    ? [publicImagePath, ...existingGallery.filter((u) => u !== publicImagePath)]
    : existingGallery.includes(publicImagePath)
      ? existingGallery
      : [...existingGallery, publicImagePath];

  const nextPrimaryUrl = setAsPrimary ? publicImagePath : (product.image_url ?? '').trim() || publicImagePath;

  await db
    .prepare('UPDATE products SET image_url = ?, gallery_images_json = ?, updated_at = ? WHERE id = ?')
    .bind(nextPrimaryUrl, JSON.stringify(nextGallery), now, productId)
    .run();

  return {
    ok: true,
    image: {
      id: imageId,
      product_id: productId,
      mime_type: mimeType,
      alt_text: altText,
      sort_order: sortOrder,
      url: publicImagePath,
      created_at: now,
    },
    image_url: nextPrimaryUrl,
    gallery_images: nextGallery,
  };
}

export async function deleteProductImage(
  db: D1DatabaseLike,
  productId: string,
  imageId: string
): Promise<{ ok: true; image_url: string; gallery_images: string[] } | { ok: false; status: number; error: string }> {
  await ensureProductPhase2Schema(db);

  const product = await db
    .prepare('SELECT id, image_url, gallery_images_json FROM products WHERE id = ? LIMIT 1')
    .bind(productId)
    .first<{ id: string; image_url: string | null; gallery_images_json: string | null }>();

  if (!product) {
    return { ok: false, status: 404, error: 'محصول مورد نظر یافت نشد.' };
  }

  const delRes = await db
    .prepare('DELETE FROM product_images WHERE id = ? AND product_id = ?')
    .bind(imageId, productId)
    .run();

  if (Number(delRes.meta.changes ?? 0) === 0) {
    return { ok: false, status: 404, error: 'تصویر مورد نظر یافت نشد.' };
  }

  const targetUrl = `${PRODUCT_IMAGE_PREFIX}${encodeURIComponent(imageId)}`;
  const rawTargetUrl = `${PRODUCT_IMAGE_PREFIX}${imageId}`;
  const isSameImage = (u: string) => u === targetUrl || u === rawTargetUrl;

  const nextGallery = parseJsonStringArray(product.gallery_images_json).filter((u) => !isSameImage(u));
  const currentPrimary = (product.image_url ?? '').trim();
  const nextPrimaryUrl = isSameImage(currentPrimary) ? (nextGallery[0] ?? '') : currentPrimary;
  const now = new Date().toISOString();

  await db
    .prepare('UPDATE products SET image_url = ?, gallery_images_json = ?, updated_at = ? WHERE id = ?')
    .bind(nextPrimaryUrl, JSON.stringify(nextGallery), now, productId)
    .run();

  return {
    ok: true,
    image_url: nextPrimaryUrl,
    gallery_images: nextGallery,
  };
}

/**
 * Deletes rows from product_images for a product that are no longer referenced
 * in its primary image_url or gallery_images_json.
 */
export async function cleanupOrphanedProductImages(
  db: D1DatabaseLike,
  productId: string,
  referencedUrls: string[]
): Promise<number> {
  await ensureProductPhase2Schema(db);
  const existingRows = await db
    .prepare('SELECT id FROM product_images WHERE product_id = ?')
    .bind(productId)
    .all<{ id: string }>();

  if (existingRows.results.length === 0) {
    return 0;
  }

  const keepIds = new Set<string>();
  for (const url of referencedUrls) {
    const id = extractUploadedImageIdFromUrl(url);
    if (id) keepIds.add(id);
  }

  const orphanIds = existingRows.results.map((r) => r.id).filter((id) => !keepIds.has(id));
  if (orphanIds.length === 0) {
    return 0;
  }

  const statements = orphanIds.map((id) =>
    db.prepare('DELETE FROM product_images WHERE id = ? AND product_id = ?').bind(id, productId)
  );
  await db.batch(statements);
  return orphanIds.length;
}
