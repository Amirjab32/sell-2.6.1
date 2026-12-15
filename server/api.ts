import {
  changeAdminPassword,
  extractSessionToken,
  isAdminPasswordConfigured,
  loginWithAdminPassword,
  logoutAdminSession,
  setupInitialAdminPassword,
  verifyAdminAccess,
} from './admin-auth';
import { verifySyncAuth } from './auth';
import {
  type BannerMutationInput,
  createAdminBanner,
  deleteAdminBanner,
  getBannerImagePayload,
  listAdminBanners,
  listPublicBannersWithStatus,
  reorderAdminBanners,
  updateAdminBanner,
} from './banners';
import {
  getHealthStatus,
  parseCatalogQueryParams,
  queryPublicCatalog,
  queryPublicProductByIdOrSlug,
} from './catalog';
import type { D1DatabaseLike, ServerEnvConfig } from './db-types';
import { fetchAndEnrichFromDigikala } from './digikala';
import { deleteProductImage, getProductImageBinary, uploadProductImage } from './media';
import type { AdminProductUpdateInput } from './product-admin';
import {
  getAdminProductDetail,
  listAdminProducts,
  updateAdminProduct,
  updateAdminProductFlags,
} from './product-admin';
import {
  buildCustomerSessionCookie,
  changeCustomerPassword,
  createCustomerAddress,
  deleteCustomerAddress,
  extractCustomerSession,
  listCustomerAddresses,
  loginCustomerWithPassword,
  logoutCustomerSession,
  registerCustomerWithPassword,
  requestCustomerOtp,
  resetCustomerPassword,
  updateCustomerAddress,
  updateCustomerProfile,
  verifyCustomerOtp,
  verifyCustomerSession,
} from './customer-auth';
import {
  createCheckoutOrder,
  getCustomerOrderByCode,
  getMockPaymentInfo,
  handleMockPaymentComplete,
  handleZarinpalCallback,
  listAdminOrders,
  listCustomerOrders,
  trackPublicOrder,
  updateAdminOrder,
} from './orders';
import { resolvePublicOrigin } from './seo';
import { getPublicSiteSettings, validateAndUpdateSiteSettings } from './settings';
import {
  fetchCatalogFromSourceUrl,
  getAdminSyncLogs,
  recordSyncErrorLog,
  runCatalogSync,
} from './sync';
import type { AdminOrderFilter, AdminProductFilter } from '../src/types/catalog';

export const API_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Admin-Sync-Token, X-Admin-Session, X-Customer-Session, X-Requested-With',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...API_CORS_HEADERS,
    },
  });
}

function privateJsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders ?? {}),
    },
  });
}

function redirectResponse(targetUrl: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: targetUrl,
      'Cache-Control': 'no-store',
    },
  });
}

export async function handleApiRequest(
  request: Request,
  db: D1DatabaseLike,
  env: ServerEnvConfig
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: API_CORS_HEADERS,
    });
  }

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const environment = env.APP_ENV || 'development';

  try {
    // 1. GET /api/health
    if (request.method === 'GET' && pathname === '/api/health') {
      const health = await getHealthStatus(db, environment);
      return jsonResponse(health, 200);
    }

    // 2. GET /api/catalog or /api/products
    if (request.method === 'GET' && (pathname === '/api/catalog' || pathname === '/api/products')) {
      const params = parseCatalogQueryParams(url.searchParams);
      const catalog = await queryPublicCatalog(db, params, environment, env.MEDIA_BASE_URL);
      return jsonResponse(catalog, 200);
    }

    // 2.1. GET /api/settings (Public storefront & contact settings)
    if (request.method === 'GET' && pathname === '/api/settings') {
      const settings = await getPublicSiteSettings(db);
      return jsonResponse({ settings }, 200);
    }

    // 2.5. GET /api/products/image/:id (Public modular WebP product image with CDN immutable cache)
    if (request.method === 'GET') {
      const prodImgMatch = pathname.match(/^\/api\/products\/image\/([^/]+)$/);
      if (prodImgMatch) {
        const imageId = decodeURIComponent(prodImgMatch[1]);
        const payload = await getProductImageBinary(db, imageId);
        if (!payload) {
          return jsonResponse({ error: 'Product image not found' }, 404);
        }
        return new Response(new Uint8Array(payload.bytes), {
          status: 200,
          headers: {
            'Content-Type': payload.mimeType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            ...API_CORS_HEADERS,
          },
        });
      }
    }

    // 3. GET /api/catalog/:idOrSlug or /api/products/:idOrSlug
    if (request.method === 'GET') {
      const detailMatch = pathname.match(/^\/api\/(?:catalog|products)\/([^/]+)$/);
      if (detailMatch) {
        const idOrSlug = decodeURIComponent(detailMatch[1]);
        const detail = await queryPublicProductByIdOrSlug(db, idOrSlug, env.MEDIA_BASE_URL);
        if (!detail) {
          return jsonResponse({ error: 'Product not found' }, 404);
        }
        return jsonResponse(detail, 200);
      }
    }

    // 4. POST /api/sync/import-from-source (Protected)
    if (request.method === 'POST' && pathname === '/api/sync/import-from-source') {
      const authResult = verifySyncAuth(request.headers, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }

      let rawBody: unknown = null;
      const contentType = request.headers.get('Content-Type') ?? '';
      if (contentType.includes('application/json')) {
        const text = await request.text();
        if (text.trim()) {
          try {
            rawBody = JSON.parse(text);
          } catch {
            return jsonResponse({ error: 'Invalid JSON request body' }, 400);
          }
        }
      }

      const bodyObj =
        rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
          ? (rawBody as { items?: unknown; products?: unknown; mode?: 'merge' | 'replace' })
          : null;

      const hasDirectItems =
        Array.isArray(rawBody) ||
        (bodyObj !== null && (Array.isArray(bodyObj.items) || Array.isArray(bodyObj.products)));

      let payloadToSync: unknown;
      if (hasDirectItems) {
        payloadToSync = rawBody;
      } else {
        const sourceUrl = env.SOURCE_CATALOG_URL?.trim();
        if (!sourceUrl) {
          return jsonResponse(
            {
              error:
                'SOURCE_CATALOG_URL is not configured and no direct catalog payload was provided.',
            },
            500
          );
        }
        payloadToSync = await fetchCatalogFromSourceUrl(sourceUrl, env.SOURCE_CATALOG_TOKEN);
      }

      const modeParam = url.searchParams.get('mode');
      const overrideMode =
        modeParam === 'replace' || modeParam === 'merge' ? modeParam : bodyObj?.mode;

      const report = await runCatalogSync(db, payloadToSync, overrideMode);
      return jsonResponse(report, 200);
    }

    // 5. GET /api/banners (Public active hero slides)
    if (request.method === 'GET' && pathname === '/api/banners') {
      const { items, totalCount, seeded } = await listPublicBannersWithStatus(db);
      return jsonResponse({ items, totalCount, seeded }, 200);
    }

    // 6. GET /api/banners/image/:id (Public uploaded banner image binary)
    if (request.method === 'GET') {
      const imgMatch = pathname.match(/^\/api\/banners\/image\/([^/]+)$/);
      if (imgMatch) {
        const bannerId = decodeURIComponent(imgMatch[1]);
        const payload = await getBannerImagePayload(db, bannerId);
        if (!payload) {
          return jsonResponse({ error: 'Banner image not found' }, 404);
        }
        if ('redirectUrl' in payload) {
          return Response.redirect(new URL(payload.redirectUrl, url.origin).toString(), 302);
        }
        return new Response(new Uint8Array(payload.bytes), {
          status: 200,
          headers: {
            'Content-Type': payload.contentType,
            'Cache-Control': 'public, max-age=3600',
            ...API_CORS_HEADERS,
          },
        });
      }
    }

    // 7. Admin Auth & Session Routes (Database-backed salted PBKDF2 + hashed sessions)
    if (pathname === '/api/admin/auth-status' && request.method === 'GET') {
      const configured = await isAdminPasswordConfigured(db);
      return jsonResponse({ configured }, 200);
    }

    if (pathname === '/api/admin/setup-password' && request.method === 'POST') {
      let body: { password?: unknown };
      try {
        body = (await request.json()) as { password?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await setupInitialAdminPassword(db, body?.password);
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ sessionToken: result.sessionToken, expiresAt: result.expiresAt }, 201);
    }

    if (pathname === '/api/admin/login' && request.method === 'POST') {
      let body: { password?: unknown };
      try {
        body = (await request.json()) as { password?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await loginWithAdminPassword(db, body?.password);
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ sessionToken: result.sessionToken, expiresAt: result.expiresAt }, 200);
    }

    if (pathname === '/api/admin/logout' && request.method === 'POST') {
      await logoutAdminSession(db, request.headers);
      return jsonResponse({ ok: true }, 200);
    }

    if (pathname === '/api/admin/change-password' && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      let body: { currentPassword?: unknown; newPassword?: unknown };
      try {
        body = (await request.json()) as { currentPassword?: unknown; newPassword?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await changeAdminPassword(
        db,
        body?.currentPassword,
        body?.newPassword,
        extractSessionToken(request.headers)
      );
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ ok: true }, 200);
    }

    // 8. Admin Banner Management Routes (Protected by DB Session or ADMIN_SYNC_TOKEN)
    if (pathname === '/api/admin/verify' && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      return jsonResponse({ ok: true }, 200);
    }

    if (pathname === '/api/admin/banners' && request.method === 'GET') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const items = await listAdminBanners(db);
      return jsonResponse({ items }, 200);
    }

    if (pathname === '/api/admin/banners' && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      let body: BannerMutationInput;
      try {
        body = (await request.json()) as BannerMutationInput;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await createAdminBanner(db, body);
      if (!result.ok) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ item: result.item }, 201);
    }

    if (pathname === '/api/admin/banners/reorder' && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      let body: { ids?: unknown };
      try {
        body = (await request.json()) as { ids?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      if (!Array.isArray(body?.ids)) {
        return jsonResponse({ error: 'ids array is required' }, 400);
      }
      const items = await reorderAdminBanners(
        db,
        body.ids.filter((v): v is string => typeof v === 'string')
      );
      return jsonResponse({ items }, 200);
    }

    const adminBannerMatch = pathname.match(/^\/api\/admin\/banners\/([^/]+)$/);
    if (adminBannerMatch) {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const bannerId = decodeURIComponent(adminBannerMatch[1]);

      if (request.method === 'PUT') {
        let body: BannerMutationInput;
        try {
          body = (await request.json()) as BannerMutationInput;
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body' }, 400);
        }
        const result = await updateAdminBanner(db, bannerId, body);
        if (!result.ok) {
          return jsonResponse({ error: result.error }, result.status);
        }
        return jsonResponse({ item: result.item }, 200);
      }

      if (request.method === 'DELETE') {
        const deleted = await deleteAdminBanner(db, bannerId);
        if (!deleted) {
          return jsonResponse({ error: 'Banner not found' }, 404);
        }
        return jsonResponse({ ok: true }, 200);
      }
    }

    // 8.5. Admin Site Settings & Manual Sync Routes (Protected)
    if (pathname === '/api/admin/settings') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }

      if (request.method === 'GET') {
        const settings = await getPublicSiteSettings(db);
        return jsonResponse({ settings }, 200);
      }

      if (request.method === 'PUT') {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body' }, 400);
        }
        const result = await validateAndUpdateSiteSettings(db, body);
        if (result.ok === false) {
          return jsonResponse({ error: result.error }, result.status);
        }
        return jsonResponse({ settings: result.settings }, 200);
      }
    }

    if (pathname === '/api/admin/sync-logs' && request.method === 'GET') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const logsData = await getAdminSyncLogs(db, 5);
      return jsonResponse(logsData, 200);
    }

    if (pathname === '/api/admin/sync-from-source' && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }

      const sourceUrl = env.SOURCE_CATALOG_URL?.trim();
      if (!sourceUrl) {
        return jsonResponse(
          {
            error:
              'نشانی کاتالوگ سایت اول (SOURCE_CATALOG_URL) در تنظیمات سرور تعریف نشده است.',
          },
          400
        );
      }

      let overrideMode: 'merge' | 'replace' | undefined;
      const modeParam = url.searchParams.get('mode');
      if (modeParam === 'replace' || modeParam === 'merge') {
        overrideMode = modeParam;
      } else {
        const contentType = request.headers.get('Content-Type') ?? '';
        if (contentType.includes('application/json')) {
          try {
            const text = await request.text();
            if (text.trim()) {
              const parsedBody = JSON.parse(text) as { mode?: unknown };
              if (parsedBody?.mode === 'replace' || parsedBody?.mode === 'merge') {
                overrideMode = parsedBody.mode;
              }
            }
          } catch {
            return jsonResponse({ error: 'Invalid JSON request body' }, 400);
          }
        }
      }

      try {
        const payloadToSync = await fetchCatalogFromSourceUrl(sourceUrl, env.SOURCE_CATALOG_TOKEN);
        const report = await runCatalogSync(db, payloadToSync, overrideMode);
        return jsonResponse(report, 200);
      } catch (syncErr) {
        const safeMsg =
          syncErr instanceof Error
            ? syncErr.message.replace(/https?:\/\/\S+/gi, '[source]')
            : 'خطا در همگام‌سازی با سایت اول';
        await recordSyncErrorLog(db, safeMsg).catch(() => {});
        return jsonResponse({ error: safeMsg }, 502);
      }
    }

    // 9. Admin Product, SEO, Gallery & Digikala Enrichment Routes (Protected)
    if (pathname === '/api/admin/products' && request.method === 'GET') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const q = (url.searchParams.get('q') ?? '').trim();
      const rawFilter = (url.searchParams.get('filter') ?? 'all').trim();
      const filter: AdminProductFilter =
        rawFilter === 'featured' ||
        rawFilter === 'no_gallery' ||
        rawFilter === 'no_seo' ||
        rawFilter === 'hidden'
          ? rawFilter
          : 'all';
      const result = await listAdminProducts(db, { q, filter });
      return jsonResponse(result, 200);
    }

    const fetchDigikalaMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)\/fetch-digikala$/);
    if (fetchDigikalaMatch && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const productId = decodeURIComponent(fetchDigikalaMatch[1]);
      let body: {
        overwriteBrand?: unknown;
        overwriteDescription?: unknown;
        overwriteSpecs?: unknown;
        digikalaInput?: unknown;
      } = {};
      const contentType = request.headers.get('Content-Type') ?? '';
      if (contentType.includes('application/json')) {
        try {
          const text = await request.text();
          if (text.trim()) {
            body = JSON.parse(text) as typeof body;
          }
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body' }, 400);
        }
      }
      if (
        body?.digikalaInput !== undefined &&
        body?.digikalaInput !== null &&
        typeof body.digikalaInput !== 'string'
      ) {
        return jsonResponse({ error: 'فرمت ورودی لینک یا شناسه دیجی‌کالا نامعتبر است.' }, 400);
      }
      const digikalaInput =
        typeof body?.digikalaInput === 'string' && body.digikalaInput.trim()
          ? body.digikalaInput.trim()
          : undefined;
      const result = await fetchAndEnrichFromDigikala(db, productId, {
        overwriteBrand: body?.overwriteBrand === true,
        overwriteDescription: body?.overwriteDescription === true,
        overwriteSpecs: body?.overwriteSpecs === false ? false : true,
        digikalaInput,
      });
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse(result, 200);
    }

    const uploadProdImgMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)\/upload-image$/);
    if (uploadProdImgMatch && request.method === 'POST') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const productId = decodeURIComponent(uploadProdImgMatch[1]);
      const contentType = (request.headers.get('Content-Type') ?? '').toLowerCase();

      if (contentType.includes('multipart/form-data')) {
        try {
          const form = await request.formData();
          const fileEntry = form.get('file');
          if (!fileEntry || typeof fileEntry === 'string') {
            return jsonResponse({ error: 'فایل تصویر ارسال نشده است.' }, 400);
          }
          const buf = new Uint8Array(await fileEntry.arrayBuffer());
          const altText = form.get('altText');
          const setAsPrimary = form.get('setAsPrimary') === 'true' || form.get('setAsPrimary') === '1';
          const result = await uploadProductImage(db, productId, {
            bytes: buf,
            mimeType: fileEntry.type,
            altText: typeof altText === 'string' ? altText : '',
            setAsPrimary,
          });
          if (result.ok === false) {
            return jsonResponse({ error: result.error }, result.status);
          }
          return jsonResponse(result, 201);
        } catch {
          return jsonResponse({ error: 'خطا در پردازش فرم آپلود تصویر.' }, 400);
        }
      }

      let body: {
        dataUrl?: unknown;
        dataBase64?: unknown;
        mimeType?: unknown;
        altText?: unknown;
        setAsPrimary?: unknown;
      };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await uploadProductImage(db, productId, body ?? {});
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse(result, 201);
    }

    const deleteProdImgMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)\/images\/([^/]+)$/);
    if (deleteProdImgMatch && request.method === 'DELETE') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const productId = decodeURIComponent(deleteProdImgMatch[1]);
      const imageId = decodeURIComponent(deleteProdImgMatch[2]);
      const result = await deleteProductImage(db, productId, imageId);
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse(result, 200);
    }

    const prodFlagsMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)\/flags$/);
    if (prodFlagsMatch && request.method === 'PATCH') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const productId = decodeURIComponent(prodFlagsMatch[1]);
      let body: { is_featured?: unknown; is_visible?: unknown };
      try {
        body = (await request.json()) as { is_featured?: unknown; is_visible?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await updateAdminProductFlags(db, productId, body ?? {});
      if (result.ok === false) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ item: result.item }, 200);
    }

    const adminProductMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)$/);
    if (adminProductMatch) {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return jsonResponse({ error: authResult.error }, authResult.status);
      }
      const productId = decodeURIComponent(adminProductMatch[1]);

      if (request.method === 'GET') {
        const detail = await getAdminProductDetail(db, productId);
        if (!detail) {
          return jsonResponse({ error: 'Product not found' }, 404);
        }
        return jsonResponse(detail, 200);
      }

      if (request.method === 'PATCH' || request.method === 'PUT') {
        let body: AdminProductUpdateInput;
        try {
          body = (await request.json()) as AdminProductUpdateInput;
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body' }, 400);
        }
        const result = await updateAdminProduct(db, productId, body ?? {});
        if (result.ok === false) {
          return jsonResponse({ error: result.error }, result.status);
        }
        return jsonResponse({ item: result.item }, 200);
      }
    }

    // 9.5. Admin Orders Management Routes (Protected)
    if (pathname === '/api/admin/orders' && request.method === 'GET') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return privateJsonResponse({ error: authResult.error }, authResult.status);
      }
      const q = (url.searchParams.get('q') ?? '').trim();
      const rawStatus = (url.searchParams.get('status') ?? 'all').trim();
      const statusFilter: AdminOrderFilter =
        rawStatus === 'paid' ||
        rawStatus === 'packing' ||
        rawStatus === 'shipped' ||
        rawStatus === 'pending_payment' ||
        rawStatus === 'failed' ||
        rawStatus === 'cancelled'
          ? rawStatus
          : 'all';
      const result = await listAdminOrders(db, { status: statusFilter, q });
      return privateJsonResponse(result, 200);
    }

    const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (adminOrderMatch && request.method === 'PATCH') {
      const authResult = await verifyAdminAccess(request.headers, db, env.ADMIN_SYNC_TOKEN);
      if (authResult.authorized === false) {
        return privateJsonResponse({ error: authResult.error }, authResult.status);
      }
      const orderId = decodeURIComponent(adminOrderMatch[1]);
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await updateAdminOrder(db, orderId, body);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse({ item: result.item }, 200);
    }

    // 10. Customer Email OTP Auth, Password Auth, Profile, Address Book, Orders & Payment Gateway Routes
    if (pathname === '/api/customer/auth/request-otp' && request.method === 'POST') {
      let body: { email?: unknown; purpose?: unknown };
      try {
        body = (await request.json()) as { email?: unknown; purpose?: unknown };
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await requestCustomerOtp(db, env, body?.email, fetch, body?.purpose);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse(result, 200);
    }

    if (pathname === '/api/customer/auth/verify-otp' && request.method === 'POST') {
      let body: { email?: unknown; code?: unknown };
      try {
        body = (await request.json()) as { email?: unknown; code?: unknown };
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await verifyCustomerOtp(db, body?.email, body?.code);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse(
        {
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
          customer: result.customer,
        },
        200,
        {
          'Set-Cookie': buildCustomerSessionCookie(result.sessionToken, request),
        }
      );
    }

    if (pathname === '/api/auth/register' && request.method === 'POST') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await registerCustomerWithPassword(db, body);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse(
        {
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
          customer: result.customer,
        },
        201,
        {
          'Set-Cookie': buildCustomerSessionCookie(result.sessionToken, request),
        }
      );
    }

    if (pathname === '/api/auth/login-password' && request.method === 'POST') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await loginCustomerWithPassword(db, body);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse(
        {
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
          customer: result.customer,
        },
        200,
        {
          'Set-Cookie': buildCustomerSessionCookie(result.sessionToken, request),
        }
      );
    }

    if (pathname === '/api/auth/reset-password' && request.method === 'POST') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await resetCustomerPassword(db, body);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse(
        {
          ok: true,
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
          customer: result.customer,
        },
        200,
        {
          'Set-Cookie': buildCustomerSessionCookie(result.sessionToken, request),
        }
      );
    }

    if (pathname === '/api/auth/change-password' && request.method === 'POST') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const { token } = extractCustomerSession(request);
      const result = await changeCustomerPassword(db, auth.customer.id, body, token);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse({ ok: true, customer: result.customer }, 200);
    }

    if (pathname === '/api/customer/logout' && request.method === 'POST') {
      await logoutCustomerSession(request, db);
      return privateJsonResponse({ ok: true }, 200, {
        'Set-Cookie': buildCustomerSessionCookie('', request, 0),
      });
    }

    if (pathname === '/api/customer/me' && request.method === 'GET') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      return privateJsonResponse({ customer: auth.customer }, 200);
    }

    if (pathname === '/api/customer/profile' && request.method === 'PUT') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await updateCustomerProfile(db, auth.customer.id, body);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse({ customer: result.customer }, 200);
    }

    if (pathname === '/api/account/addresses') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }

      if (request.method === 'GET') {
        const items = await listCustomerAddresses(db, auth.customer.id);
        return privateJsonResponse({ items }, 200);
      }

      if (request.method === 'POST') {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
        }
        const result = await createCustomerAddress(db, auth.customer.id, body);
        if (result.ok === false) {
          return privateJsonResponse({ error: result.error }, result.status);
        }
        return privateJsonResponse({ item: result.item }, 201);
      }
    }

    const accountAddressMatch = pathname.match(/^\/api\/account\/addresses\/([^/]+)$/);
    if (accountAddressMatch) {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      const addressId = decodeURIComponent(accountAddressMatch[1]);

      if (request.method === 'PUT') {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
        }
        const result = await updateCustomerAddress(db, auth.customer.id, addressId, body);
        if (result.ok === false) {
          return privateJsonResponse({ error: result.error }, result.status);
        }
        return privateJsonResponse({ item: result.item }, 200);
      }

      if (request.method === 'DELETE') {
        const result = await deleteCustomerAddress(db, auth.customer.id, addressId);
        if (result.ok === false) {
          return privateJsonResponse({ error: result.error }, result.status);
        }
        return privateJsonResponse({ ok: true }, 200);
      }
    }

    if (pathname === '/api/orders/checkout' && request.method === 'POST') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return privateJsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      const result = await createCheckoutOrder(db, env, auth.customer, body, request);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse(
        {
          order: result.order,
          paymentUrl: result.paymentUrl,
          authority: result.authority,
        },
        201
      );
    }

    if (pathname === '/api/orders/my' && request.method === 'GET') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      const orders = await listCustomerOrders(db, auth.customer.id);
      return privateJsonResponse({ orders }, 200);
    }

    if (pathname === '/api/orders/track' && request.method === 'GET') {
      const orderCode = url.searchParams.get('orderCode') ?? '';
      const phone = url.searchParams.get('phone') ?? '';
      const result = await trackPublicOrder(db, orderCode, phone);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse({ order: result.order }, 200);
    }

    const orderDetailMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (orderDetailMatch && request.method === 'GET') {
      const auth = await verifyCustomerSession(request, db);
      if (auth.authenticated === false) {
        return privateJsonResponse({ error: auth.error }, auth.status);
      }
      const orderCode = decodeURIComponent(orderDetailMatch[1]);
      const order = await getCustomerOrderByCode(db, auth.customer.id, orderCode);
      if (!order) {
        return privateJsonResponse({ error: 'سفارش مورد نظر یافت نشد.' }, 404);
      }
      return privateJsonResponse({ order }, 200);
    }

    if (pathname === '/api/payment/callback' && request.method === 'GET') {
      const origin = resolvePublicOrigin(request, env.PUBLIC_SITE_URL);
      const { redirectPath } = await handleZarinpalCallback(db, env, url.searchParams);
      return redirectResponse(new URL(redirectPath, origin).toString());
    }

    if (pathname === '/api/payment/mock-info' && request.method === 'GET') {
      const orderCode = url.searchParams.get('orderCode') ?? '';
      const authority = url.searchParams.get('authority') ?? '';
      const result = await getMockPaymentInfo(db, env, orderCode, authority);
      if (result.ok === false) {
        return privateJsonResponse({ error: result.error }, result.status);
      }
      return privateJsonResponse({ info: result.info }, 200);
    }

    if (pathname === '/api/payment/mock-complete' && request.method === 'POST') {
      const origin = resolvePublicOrigin(request, env.PUBLIC_SITE_URL);
      const contentType = (request.headers.get('Content-Type') ?? '').toLowerCase();
      let orderCode = '';
      let authority = '';
      let action = '';

      if (contentType.includes('application/json')) {
        try {
          const parsed = (await request.json()) as {
            orderCode?: unknown;
            authority?: unknown;
            action?: unknown;
          };
          orderCode = typeof parsed?.orderCode === 'string' ? parsed.orderCode : '';
          authority = typeof parsed?.authority === 'string' ? parsed.authority : '';
          action = typeof parsed?.action === 'string' ? parsed.action : '';
        } catch {
          orderCode = '';
        }
      } else {
        const rawText = await request.text();
        const formParams = new URLSearchParams(rawText);
        orderCode = formParams.get('orderCode') ?? '';
        authority = formParams.get('authority') ?? '';
        action = formParams.get('action') ?? '';
      }

      const { redirectPath } = await handleMockPaymentComplete(db, env, {
        orderCode,
        authority,
        action,
      });
      return redirectResponse(new URL(redirectPath, origin).toString());
    }

    return jsonResponse({ error: 'Not Found' }, 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return jsonResponse({ error: message }, 500);
  }
}
