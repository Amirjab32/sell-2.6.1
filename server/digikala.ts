import type { AdminProduct, ProductSpec } from '../src/types/catalog';
import type { D1DatabaseLike } from './db-types';
import { ensureProductPhase2Schema } from './schema-compat';

const DIGIKALA_TIMEOUT_MS = 4500;
const CUSTOM_IMAGE_PREFIX = '/api/products/image/';
const WORKER_COOKIE_TTL_MS = 5 * 60 * 1000;

interface CachedWorkerCookies {
  pairs: Array<[string, string]>;
  updatedAt: number;
}

let cachedWorkerCookies: CachedWorkerCookies | null = null;

export function toEnglishDigits(str: string | null | undefined): string {
  if (!str) return '';
  return String(str)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}

export function extractDkpId(rawInput: string | null | undefined): string | null {
  if (!rawInput || typeof rawInput !== 'string') return null;
  let decoded = rawInput.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {}
  const cleaned = toEnglishDigits(decoded);
  if (/^\d{3,10}$/.test(cleaned)) return cleaned;
  const m1 = cleaned.match(/dkp[-_/]?(\d{3,10})/i);
  if (m1) return m1[1];
  const m2 = cleaned.match(/product_?id=(\d{3,10})/i);
  if (m2) return m2[1];
  const m3 = cleaned.match(/\/product(?:s)?\/(\d{3,10})/i);
  if (m3) return m3[1];
  return null;
}

export function extractDigikalaProductId(sourceUrl: string | null | undefined): string | null {
  return extractDkpId(sourceUrl);
}

function mergeSetCookiesIntoJarEdge(jar: Map<string, string>, headers: Headers): void {
  let rawHeaders: string[] = [];
  const headerWithGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headerWithGetSetCookie.getSetCookie === 'function') {
    rawHeaders = headerWithGetSetCookie.getSetCookie();
  } else {
    const single = headers.get('set-cookie');
    if (single) rawHeaders = [single];
  }

  const rawCookies: string[] = [];
  for (const headerLine of rawHeaders) {
    const withoutExpires = String(headerLine || '').replace(
      /\bexpires=(?:[a-z]{3},\s*)?[^;,]+/gi,
      ''
    );
    for (const part of withoutExpires.split(/,(?=\s*[^;,=]+=)/)) {
      if (part.trim()) rawCookies.push(part);
    }
  }

  for (const raw of rawCookies) {
    const firstSegment = String(raw || '').split(';')[0].trim();
    const eqIndex = firstSegment.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = firstSegment.slice(0, eqIndex).trim();
    const value = firstSegment.slice(eqIndex + 1).trim();
    if (!name) continue;
    if (!value || value === 'deleted') {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

function formatCookieJarEdge(jar: Map<string, string>): string {
  if (!jar || jar.size === 0) return '';
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function sleepMsEdge(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeoutEdge(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export type DigikalaEdgeFetchResult =
  | { json: Record<string, unknown>; endpointUsed: string }
  | { json: null; lastStatus: number; lastError: string };

export async function fetchDigikalaProductFromEdge(
  dkpId: string,
  fetchImpl: typeof fetch = fetch
): Promise<DigikalaEdgeFetchResult> {
  const endpoints = [
    `https://api.digikala.com/product/v1/products/${dkpId}/`,
    `https://api.digikala.com/v2/product/${dkpId}/`,
  ];

  const jar = new Map<string, string>();
  if (cachedWorkerCookies && Date.now() - cachedWorkerCookies.updatedAt < WORKER_COOKIE_TTL_MS) {
    for (const [k, v] of cachedWorkerCookies.pairs) {
      jar.set(k, v);
    }
  }

  let lastStatus = 0;
  let lastError = '';

  for (let round = 0; round < 2; round++) {
    if (round > 0) {
      jar.clear();
      cachedWorkerCookies = null;
      await sleepMsEdge(300);
    }

    let genuineNotFoundCount = 0;

    for (const endpoint of endpoints) {
      let currentUrl = endpoint;
      for (let step = 0; step < 5; step++) {
        try {
          const headers: Record<string, string> = {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
            Referer: 'https://www.digikala.com/',
            'Cache-Control': 'no-cache',
          };
          const cookieStr = formatCookieJarEdge(jar);
          if (cookieStr) headers['Cookie'] = cookieStr;

          const res = await fetchWithTimeoutEdge(
            currentUrl,
            {
              method: 'GET',
              redirect: 'manual',
              headers,
            },
            DIGIKALA_TIMEOUT_MS,
            fetchImpl
          );

          lastStatus = res.status;
          mergeSetCookiesIntoJarEdge(jar, res.headers);

          if ([301, 302, 307, 308].includes(res.status)) {
            const location = res.headers.get('location');
            if (location) {
              currentUrl = location.startsWith('http')
                ? location
                : new URL(location, currentUrl).toString();
              continue;
            }
            lastError = `ریدایرکت بدون مقصد (کد ${res.status})`;
            break;
          }

          const rawBody = await res.text();
          let json: Record<string, unknown> | null = null;
          if (rawBody && rawBody.trim().startsWith('{')) {
            try {
              const parsed = JSON.parse(rawBody);
              if (parsed && typeof parsed === 'object') {
                json = parsed as Record<string, unknown>;
              }
            } catch {
              json = null;
            }
          }

          const dataObj =
            json && json.data && typeof json.data === 'object'
              ? (json.data as Record<string, unknown>)
              : null;

          if (res.status === 200 && json && (json.status === 200 || dataObj?.product)) {
            if (dataObj?.product) {
              if (jar.size > 0) {
                cachedWorkerCookies = {
                  pairs: Array.from(jar.entries()),
                  updatedAt: Date.now(),
                };
              }
              return { json, endpointUsed: currentUrl };
            }
          }

          if (res.status === 404 && json && json.status === 404) {
            genuineNotFoundCount++;
            lastError = 'این محصول در دیجیکالا یافت نشد (۴۰۴)';
            break;
          }

          if (res.status === 200 && !json) {
            lastError = 'پاسخ غیرمنتظره امنیتی (HTML) از دیجیکالا';
            jar.clear();
            break;
          }

          if (res.status === 403 || res.status === 429) {
            lastError = `محدودیت موقت دیجیکالا (کد ${res.status})`;
            jar.clear();
            break;
          }

          lastError = `پاسخ ناموفق دیجیکالا (کد ${res.status})`;
          break;
        } catch (err) {
          lastError =
            err instanceof Error && err.name === 'AbortError'
              ? 'اتمام مهلت زمانی پاسخگویی دیجیکالا'
              : (err instanceof Error && err.message) || 'خطای شبکه';
          break;
        }
      }
    }

    if (genuineNotFoundCount >= endpoints.length) {
      break;
    }
  }

  return { json: null, lastStatus, lastError };
}

function cleanHtmlText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&zwnj;/gi, '\u200c')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractFirstUrl(node: unknown): string | null {
  if (!node) return null;
  if (typeof node === 'string') {
    const trimmed = node.trim();
    return trimmed.startsWith('https://') || trimmed.startsWith('http://') ? trimmed : null;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = extractFirstUrl(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    return extractFirstUrl(obj.url ?? obj.webp_url);
  }
  return null;
}

export interface ParsedDigikalaPayload {
  galleryImages: string[];
  brand: string;
  specs: ProductSpec[];
  description: string;
}

export function parseDigikalaApiPayload(rawJson: unknown): ParsedDigikalaPayload | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const root = rawJson as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : root;
  const product =
    dataObj.product && typeof dataObj.product === 'object'
      ? (dataObj.product as Record<string, unknown>)
      : dataObj;

  if (!product || typeof product !== 'object') return null;

  // 1. Gallery: images.main + images.list deduplicated
  const seenImages = new Set<string>();
  const galleryImages: string[] = [];
  const pushImg = (url: string | null) => {
    if (!url || seenImages.has(url)) return;
    seenImages.add(url);
    galleryImages.push(url);
  };

  const imagesObj =
    product.images && typeof product.images === 'object'
      ? (product.images as Record<string, unknown>)
      : null;

  if (imagesObj) {
    pushImg(extractFirstUrl(imagesObj.main));
    if (Array.isArray(imagesObj.list)) {
      for (const item of imagesObj.list) {
        pushImg(extractFirstUrl(item));
      }
    }
  }

  // 2. Brand
  let brand = '';
  if (product.brand && typeof product.brand === 'object') {
    const brandObj = product.brand as Record<string, unknown>;
    const fa = typeof brandObj.title_fa === 'string' ? brandObj.title_fa.trim() : '';
    const en = typeof brandObj.title_en === 'string' ? brandObj.title_en.trim() : '';
    brand = en || fa;
  } else if (typeof product.brand === 'string') {
    brand = product.brand.trim();
  }

  // 3. Technical specifications
  const specs: ProductSpec[] = [];
  if (Array.isArray(product.specifications)) {
    for (const group of product.specifications) {
      if (!group || typeof group !== 'object') continue;
      const groupObj = group as Record<string, unknown>;
      const groupTitle = typeof groupObj.title === 'string' ? groupObj.title.trim() : '';

      if (Array.isArray(groupObj.attributes)) {
        for (const attr of groupObj.attributes) {
          if (!attr || typeof attr !== 'object') continue;
          const attrObj = attr as Record<string, unknown>;
          const label = typeof attrObj.title === 'string' ? cleanHtmlText(attrObj.title) : '';
          let value = '';
          if (Array.isArray(attrObj.values)) {
            value = attrObj.values
              .map((v) => (typeof v === 'string' ? cleanHtmlText(v) : ''))
              .filter(Boolean)
              .join('، ');
          } else if (typeof attrObj.value === 'string') {
            value = cleanHtmlText(attrObj.value);
          }
          if (label && value) {
            specs.push(groupTitle ? { label, value, group: groupTitle } : { label, value });
          }
        }
      } else if (typeof groupObj.title === 'string') {
        const label = cleanHtmlText(groupObj.title);
        const value = Array.isArray(groupObj.values)
          ? groupObj.values
              .map((v) => (typeof v === 'string' ? cleanHtmlText(v) : ''))
              .filter(Boolean)
              .join('، ')
          : '';
        if (label && value) {
          specs.push({ label, value });
        }
      }
    }
  }

  // 4. Description
  let description = '';
  const reviewObj =
    product.review && typeof product.review === 'object'
      ? (product.review as Record<string, unknown>)
      : product.expert_reviews && typeof product.expert_reviews === 'object'
        ? (product.expert_reviews as Record<string, unknown>)
        : null;

  if (reviewObj && typeof reviewObj.description === 'string' && reviewObj.description.trim()) {
    description = cleanHtmlText(reviewObj.description);
  } else if (typeof product.short_description === 'string' && product.short_description.trim()) {
    description = cleanHtmlText(product.short_description);
  }

  return {
    galleryImages,
    brand,
    specs: specs.slice(0, 60),
    description,
  };
}

export interface FetchDigikalaOptions {
  overwriteBrand?: boolean;
  overwriteDescription?: boolean;
  overwriteSpecs?: boolean;
  digikalaInput?: string;
  fetchImpl?: typeof fetch;
}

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

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export async function fetchAndEnrichFromDigikala(
  db: D1DatabaseLike,
  productId: string,
  options: FetchDigikalaOptions = {}
): Promise<
  | {
      ok: true;
      dkpId: string;
      endpointUsed: 'v1' | 'v2';
      addedImagesCount: number;
      specsCount: number;
      item: AdminProduct;
    }
  | { ok: false; status: number; error: string }
> {
  await ensureProductPhase2Schema(db);

  const row = await db
    .prepare(
      `SELECT id, slug, name, brand, category, image_url, gallery_images_json, specs_json,
        description, seo_title, seo_description, image_alt, digikala_synced_at,
        price_toman, stock_status, warranty, is_featured, is_visible, source_url,
        updated_at, created_at
       FROM products WHERE id = ? LIMIT 1`
    )
    .bind(productId)
    .first<RawAdminProductRow>();

  if (!row) {
    return { ok: false, status: 404, error: 'محصول مورد نظر یافت نشد.' };
  }

  const rawInput = typeof options.digikalaInput === 'string' ? options.digikalaInput.trim() : '';
  let dkpId: string | null = null;

  if (rawInput) {
    dkpId = extractDkpId(rawInput);
    if (!dkpId) {
      return {
        ok: false,
        status: 400,
        error: 'لینک یا شناسه دیجی‌کالا نامعتبر است (مثال معتبر: dkp-123456).',
      };
    }
    const cleanedSourceUrl = `https://www.digikala.com/product/dkp-${dkpId}/`;
    const preSyncNow = new Date().toISOString();
    await db
      .prepare('UPDATE products SET source_url = ?, updated_at = ? WHERE id = ?')
      .bind(cleanedSourceUrl, preSyncNow, productId)
      .run();
    row.source_url = cleanedSourceUrl;
  } else {
    dkpId = extractDkpId(row.source_url);
    if (!dkpId) {
      return {
        ok: false,
        status: 400,
        error: 'در نشانی منبع (source_url) این کالا شناسه معتبر دیجیکالا (dkp-...) یافت نشد.',
      };
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const edgeRes = await fetchDigikalaProductFromEdge(dkpId, fetchImpl);

  if (!edgeRes.json) {
    const statusCode = edgeRes.lastStatus;
    if (statusCode === 429) {
      return {
        ok: false,
        status: 429,
        error: `${edgeRes.lastError || 'محدودیت موقت دیجیکالا (کد 429)'}. اطلاعات و قیمت فعلی محصول بدون تغییر حفظ شد؛ لطفاً کمی بعد دوباره تلاش کنید.`,
      };
    }
    if (statusCode === 404) {
      return {
        ok: false,
        status: 404,
        error: `${edgeRes.lastError || 'این محصول در دیجیکالا یافت نشد (۴۰۴)'}. اطلاعات فعلی محصول بدون تغییر باقی ماند.`,
      };
    }
    if (edgeRes.lastError === 'اتمام مهلت زمانی پاسخگویی دیجیکالا') {
      return {
        ok: false,
        status: 504,
        error: 'پاسخ‌دهی سرور دیجیکالا بیش از ۴.۵ ثانیه طول کشید. اطلاعات فعلی محصول بدون تغییر باقی ماند.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: `${edgeRes.lastError || 'دریافت اطلاعات از دیجیکالا ناموفق بود'}. اطلاعات فعلی محصول بدون تغییر حفظ شد.`,
    };
  }

  const parsedPayload = parseDigikalaApiPayload(edgeRes.json);
  if (!parsedPayload) {
    return {
      ok: false,
      status: 502,
      error: 'ساختار داده دریافت‌شده از دیجیکالا قابل پردازش نبود. اطلاعات فعلی محصول تغییر نکرد.',
    };
  }

  const endpointUsed: 'v1' | 'v2' = edgeRes.endpointUsed.includes('/v2/') ? 'v2' : 'v1';

  const existingCustomGallery = parseJsonArray<unknown>(row.gallery_images_json)
    .filter((u): u is string => typeof u === 'string' && u.trim().startsWith(CUSTOM_IMAGE_PREFIX))
    .map((u) => u.trim());

  const mergedGallery: string[] = [];
  const seen = new Set<string>();
  for (const url of [...existingCustomGallery, ...parsedPayload.galleryImages]) {
    if (!seen.has(url)) {
      seen.add(url);
      mergedGallery.push(url);
    }
  }

  const currentPrimary = (row.image_url ?? '').trim();
  const hasCustomPrimary = currentPrimary.startsWith(CUSTOM_IMAGE_PREFIX);
  const nextImageUrl = hasCustomPrimary
    ? currentPrimary
    : parsedPayload.galleryImages[0] || currentPrimary;

  const currentBrand = (row.brand ?? '').trim();
  const nextBrand =
    (options.overwriteBrand || currentBrand === '') && parsedPayload.brand
      ? parsedPayload.brand
      : currentBrand;

  const existingSpecs = parseJsonArray<ProductSpec>(row.specs_json);
  const nextSpecs =
    parsedPayload.specs.length > 0 && (options.overwriteSpecs !== false || existingSpecs.length === 0)
      ? parsedPayload.specs
      : existingSpecs;

  const currentDesc = (row.description ?? '').trim();
  const nextDescription =
    (options.overwriteDescription || currentDesc === '') && parsedPayload.description
      ? parsedPayload.description
      : currentDesc;

  const now = new Date().toISOString();

  // Safety Lock: NEVER touch price_toman, stock_status, reference_price_toman, margin_percent, or manual_price_lock
  await db
    .prepare(
      `UPDATE products SET
        image_url = ?,
        gallery_images_json = ?,
        brand = ?,
        specs_json = ?,
        description = ?,
        digikala_synced_at = ?,
        updated_at = ?
      WHERE id = ?`
    )
    .bind(
      nextImageUrl,
      JSON.stringify(mergedGallery),
      nextBrand,
      JSON.stringify(nextSpecs),
      nextDescription,
      now,
      now,
      productId
    )
    .run();

  const updatedRow = await db
    .prepare(
      `SELECT id, slug, name, brand, category, image_url, gallery_images_json, specs_json,
        description, seo_title, seo_description, image_alt, digikala_synced_at,
        price_toman, stock_status, warranty, is_featured, is_visible, source_url,
        updated_at, created_at
       FROM products WHERE id = ? LIMIT 1`
    )
    .bind(productId)
    .first<RawAdminProductRow>();

  const finalRow = updatedRow ?? {
    ...row,
    image_url: nextImageUrl,
    gallery_images_json: JSON.stringify(mergedGallery),
    brand: nextBrand,
    specs_json: JSON.stringify(nextSpecs),
    description: nextDescription,
    digikala_synced_at: now,
    updated_at: now,
  };

  return {
    ok: true,
    dkpId,
    endpointUsed,
    addedImagesCount: parsedPayload.galleryImages.length,
    specsCount: nextSpecs.length,
    item: {
      id: finalRow.id,
      slug: finalRow.slug,
      name: finalRow.name,
      brand: finalRow.brand ?? '',
      category: finalRow.category,
      image_url: finalRow.image_url ?? '',
      gallery_images: mergedGallery,
      specs: nextSpecs,
      description: finalRow.description ?? '',
      seo_title: finalRow.seo_title ?? '',
      seo_description: finalRow.seo_description ?? '',
      image_alt: finalRow.image_alt ?? '',
      price_toman: Number(finalRow.price_toman ?? 0),
      stock_status:
        finalRow.stock_status === 'out_of_stock' || finalRow.stock_status === 'call'
          ? finalRow.stock_status
          : 'in_stock',
      warranty: finalRow.warranty ?? '',
      is_featured: Boolean(finalRow.is_featured),
      is_visible: Boolean(finalRow.is_visible),
      digikala_synced_at: finalRow.digikala_synced_at ?? '',
      has_digikala_source: Boolean(extractDigikalaProductId(finalRow.source_url)),
      dkp_id: extractDigikalaProductId(finalRow.source_url),
      updated_at: finalRow.updated_at,
      created_at: finalRow.created_at,
    },
  };
}
