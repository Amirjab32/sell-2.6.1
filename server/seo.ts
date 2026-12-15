import { formatToman, getStockMeta } from '../src/lib/format';
import type { PublicProduct, StockStatus, StoreContactSettings } from '../src/types/catalog';
import { queryPublicCatalog, queryPublicProductByIdOrSlug } from './catalog';
import type { D1DatabaseLike, ServerEnvConfig } from './db-types';
import { ensureProductPhase2Schema } from './schema-compat';
import { getPublicSiteSettings } from './settings';

const SITE_NAME = 'اگزو تک';
const DEFAULT_HOME_TITLE = 'اگزو تک | فروشگاه تخصصی سخت‌افزار، لپ‌تاپ و تجهیزات گیمینگ';
const DEFAULT_HOME_DESCRIPTION =
  'فروشگاه تخصصی سخت‌افزار کامپیوتر، کارت گرافیک، لپ‌تاپ گیمینگ، مانیتور و تجهیزات حرفه‌ای گیمینگ با قیمت‌های به‌روز و گارانتی معتبر.';

export interface SeoRequestOptions {
  request: Request;
  db: D1DatabaseLike;
  env: ServerEnvConfig;
  getTemplateHtml: () => Promise<string>;
}

const INFO_PATHS = new Set(['/about', '/contact', '/warranty']);
const PRIVATE_NOINDEX_PATHS = new Set([
  '/checkout',
  '/account',
  '/order-result',
  '/orders',
  '/payment/mock',
  '/track-order',
]);

export function normalizeSeoPathname(pathname: string): string {
  if (pathname === '/') return '/';
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

export function isPrivateNoIndexPath(pathname: string): boolean {
  const normalized = normalizeSeoPathname(pathname);
  return PRIVATE_NOINDEX_PATHS.has(normalized);
}

export function isSeoManagedPath(pathname: string): boolean {
  const normalized = normalizeSeoPathname(pathname);
  return (
    normalized === '/' ||
    normalized === '/sitemap.xml' ||
    normalized === '/robots.txt' ||
    normalized === '/product' ||
    normalized.startsWith('/product/') ||
    INFO_PATHS.has(normalized) ||
    PRIVATE_NOINDEX_PATHS.has(normalized)
  );
}

export function isAdminRoutePath(pathname: string): boolean {
  try {
    const decoded = decodeURIComponent(pathname).replace(/\/+$/, '');
    return decoded === '/aدmin' || decoded.startsWith('/aدmin/');
  } catch {
    return false;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function isValidHostHeader(host: string): boolean {
  return /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host) || /^\[[0-9a-fA-F:]+\](:\d{1,5})?$/.test(host);
}

export function resolvePublicOrigin(request: Request, publicSiteUrl?: string): string {
  const configured = publicSiteUrl?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall back to request headers / URL if PUBLIC_SITE_URL is malformed
    }
  }

  const reqUrl = new URL(request.url);
  const forwardedHostRaw = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeaderRaw = request.headers.get('host')?.split(',')[0]?.trim();
  const candidateHost = forwardedHostRaw || hostHeaderRaw;

  const forwardedProtoRaw = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const protocol =
    forwardedProtoRaw === 'http' || forwardedProtoRaw === 'https'
      ? forwardedProtoRaw
      : reqUrl.protocol === 'http:' || reqUrl.protocol === 'https:'
        ? reqUrl.protocol.slice(0, -1)
        : 'https';

  if (candidateHost && isValidHostHeader(candidateHost)) {
    try {
      return new URL(`${protocol}://${candidateHost}`).origin;
    } catch {
      // Fall back to request URL origin
    }
  }

  return reqUrl.origin;
}

export function isTemporaryPreviewHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]' ||
    normalized.endsWith('.workers.dev') ||
    normalized.endsWith('.pages.dev')
  );
}

export function shouldAllowIndexing(origin: string, allowSearchIndexing?: string): boolean {
  if (allowSearchIndexing?.trim().toLowerCase() === 'true') {
    return true;
  }
  try {
    const { hostname } = new URL(origin);
    return !isTemporaryPreviewHost(hostname);
  } catch {
    return false;
  }
}

function truncateDescription(raw: string, maxLength = 155): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLength) return cleaned;
  const sliced = cleaned.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(maxLength * 0.65) ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.trim()}…`;
}

function resolveAbsoluteImageUrl(rawUrl: string | undefined | null, origin: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:')) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `${origin}${trimmed}`;
  }
  return null;
}

function collectProductImageUrls(product: PublicProduct, origin: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string | undefined | null) => {
    const abs = resolveAbsoluteImageUrl(raw, origin);
    if (abs && !seen.has(abs)) {
      seen.add(abs);
      urls.push(abs);
    }
  };

  push(product.image_url);
  for (const img of product.gallery_images) {
    push(img);
  }
  return urls;
}

function mapSchemaAvailability(stockStatus: StockStatus): string {
  switch (stockStatus) {
    case 'in_stock':
      return 'https://schema.org/InStock';
    case 'out_of_stock':
      return 'https://schema.org/OutOfStock';
    case 'call':
    default:
      return 'https://schema.org/PreOrder';
  }
}

function buildHeadTagsHtml(opts: {
  title: string;
  description: string;
  robotsContent: string;
  canonicalUrl?: string;
  ogType?: 'website' | 'product';
  ogUrl?: string;
  ogImage?: string | null;
  jsonLdBlocks?: unknown[];
}): string {
  const safeTitle = escapeHtml(opts.title);
  const safeDescription = escapeHtml(opts.description);
  const safeRobots = escapeHtml(opts.robotsContent);
  const lines: string[] = [
    `<title>${safeTitle}</title>`,
    `<meta name="robots" content="${safeRobots}" />`,
    `<meta name="description" content="${safeDescription}" />`,
  ];

  if (opts.canonicalUrl) {
    lines.push(`<link rel="canonical" href="${escapeHtml(opts.canonicalUrl)}" />`);
  }

  lines.push(
    `<meta property="og:type" content="${escapeHtml(opts.ogType ?? 'website')}" />`,
    `<meta property="og:locale" content="fa_IR" />`,
    `<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDescription}" />`
  );

  if (opts.ogUrl) {
    lines.push(`<meta property="og:url" content="${escapeHtml(opts.ogUrl)}" />`);
  }
  if (opts.ogImage) {
    lines.push(`<meta property="og:image" content="${escapeHtml(opts.ogImage)}" />`);
  }

  lines.push(
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDescription}" />`
  );
  if (opts.ogImage) {
    lines.push(`<meta name="twitter:image" content="${escapeHtml(opts.ogImage)}" />`);
  }

  if (opts.jsonLdBlocks) {
    for (const block of opts.jsonLdBlocks) {
      lines.push(`<script type="application/ld+json">${safeJsonLdStringify(block)}</script>`);
    }
  }

  return lines.join('\n    ');
}

function injectSeoIntoHtml(templateHtml: string, headTagsHtml: string, noscriptHtml: string): string {
  let html = templateHtml
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\b[^>]*\bname\s*=\s*["'](?:description|robots)["'][^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*\bproperty\s*=\s*["']og:[^"']*["'][^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*\bname\s*=\s*["']twitter:[^"']*["'][^>]*\/?>/gi, '')
    .replace(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*\/?>/gi, '')
    .replace(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');

  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `    ${headTagsHtml}\n  </head>`);
  } else {
    html = `${headTagsHtml}\n${html}`;
  }

  const trimmedNoscript = noscriptHtml.trim();
  if (trimmedNoscript) {
    const noscriptBlock = `<noscript>${trimmedNoscript}</noscript>`;
    if (/<div\s+id=["']root["']\s*>\s*<\/div>/i.test(html)) {
      html = html.replace(
        /<div\s+id=["']root["']\s*>\s*<\/div>/i,
        `<div id="root"></div>\n    ${noscriptBlock}`
      );
    } else if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `    ${noscriptBlock}\n  </body>`);
    } else {
      html = `${html}\n${noscriptBlock}`;
    }
  }

  return html;
}

function buildProductSsrBody(product: PublicProduct, primaryImage: string | null): string {
  const stockMeta = getStockMeta(product.stock_status);
  const specsRows = product.specs
    .map(
      (spec) =>
        `<tr><th scope="row">${escapeHtml(spec.label)}</th><td>${escapeHtml(spec.value)}</td></tr>`
    )
    .join('');

  return [
    `<div dir="rtl" class="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-6">`,
    `<nav aria-label="مسیر صفحه">`,
    `<a href="/">خانه</a>`,
    product.category
      ? ` <span aria-hidden="true">/</span> <a href="/?category=${escapeHtml(encodeURIComponent(product.category))}">${escapeHtml(product.category)}</a>`
      : '',
    product.brand
      ? ` <span aria-hidden="true">/</span> <a href="/?brand=${escapeHtml(encodeURIComponent(product.brand))}">${escapeHtml(product.brand)}</a>`
      : '',
    ` <span aria-hidden="true">/</span> <span>${escapeHtml(product.name)}</span>`,
    `</nav>`,
    `<article class="space-y-4">`,
    `<h1 dir="auto">${escapeHtml(product.name)}</h1>`,
    product.brand ? `<p>برند: ${escapeHtml(product.brand)}</p>` : '',
    product.category ? `<p>دسته‌بندی: ${escapeHtml(product.category)}</p>` : '',
    `<p>وضعیت موجودی: ${escapeHtml(stockMeta.label)}</p>`,
    product.stock_status !== 'out_of_stock' && product.price_toman > 0
      ? `<p>قیمت: ${escapeHtml(formatToman(product.price_toman))}</p>`
      : '',
    product.warranty ? `<p>گارانتی: ${escapeHtml(product.warranty)}</p>` : '',
    primaryImage
      ? `<img src="${escapeHtml(primaryImage)}" alt="${escapeHtml(product.image_alt || product.name)}" />`
      : '',
    product.description
      ? `<section><h2>معرفی و توضیحات محصول</h2><p>${escapeHtml(product.description)}</p></section>`
      : '',
    specsRows
      ? `<section><h2>مشخصات فنی</h2><table><tbody>${specsRows}</tbody></table></section>`
      : '',
    `</article>`,
    `</div>`,
  ].join('');
}

function buildNotFoundSsrBody(): string {
  return [
    `<div dir="rtl" class="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">`,
    `<h1>محصول مورد نظر یافت نشد</h1>`,
    `<p>ممکن است این کالا از ویترین فروشگاه خارج شده یا آدرس آن تغییر کرده باشد.</p>`,
    `<a href="/">بازگشت به صفحه اصلی</a>`,
    `</div>`,
  ].join('');
}

function buildHomeSsrBody(opts: {
  heading: string;
  description: string;
  categories: Array<{ name: string; count: number }>;
  products: PublicProduct[];
}): string {
  const categoryLinks = opts.categories
    .slice(0, 12)
    .map(
      (c) =>
        `<li><a href="/?category=${escapeHtml(encodeURIComponent(c.name))}">${escapeHtml(c.name)}</a></li>`
    )
    .join('');

  const productLinks = opts.products
    .slice(0, 12)
    .map((p) => {
      const priceLabel =
        p.stock_status === 'out_of_stock'
          ? 'ناموجود'
          : p.price_toman > 0
            ? formatToman(p.price_toman)
            : 'استعلام قیمت';
      return `<li><a href="/product/${escapeHtml(encodeURIComponent(p.slug))}">${escapeHtml(p.name)}</a> — <span>${escapeHtml(priceLabel)}</span></li>`;
    })
    .join('');

  return [
    `<div dir="rtl" class="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-6">`,
    `<main class="space-y-4">`,
    `<h1>${escapeHtml(opts.heading)}</h1>`,
    `<p>${escapeHtml(opts.description)}</p>`,
    categoryLinks ? `<nav aria-label="دسته‌بندی کالاها"><ul>${categoryLinks}</ul></nav>` : '',
    productLinks ? `<section aria-label="محصولات"><ul>${productLinks}</ul></section>` : '',
    `</main>`,
    `</div>`,
  ].join('');
}

function buildOrganizationJsonLd(origin: string, contact: StoreContactSettings): Record<string, unknown> {
  const sameAs = [contact.telegramUrl, contact.whatsappUrl]
    .map((u) => u.trim())
    .filter((u) => u.startsWith('https://') || u.startsWith('http://'));

  const org: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: `${origin}/`,
  };

  if (contact.phone.trim()) {
    org.telephone = contact.phone.trim();
  }
  if (contact.address.trim()) {
    org.address = {
      '@type': 'PostalAddress',
      streetAddress: contact.address.trim(),
      addressCountry: 'IR',
    };
  }
  if (sameAs.length > 0) {
    org.sameAs = sameAs;
  }
  return org;
}

function buildWebSiteJsonLd(origin: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: `${origin}/`,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

function buildHtmlResponse(
  html: string,
  status: number,
  allowIndexing: boolean,
  isHead: boolean,
  robotsTagOverride?: string
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=0, must-revalidate',
  };
  if (!allowIndexing || status === 404) {
    headers['X-Robots-Tag'] = 'noindex, nofollow';
  } else if (robotsTagOverride) {
    headers['X-Robots-Tag'] = robotsTagOverride;
  }
  return new Response(isHead ? null : html, { status, headers });
}

async function handleRobotsTxt(origin: string, allowIndexing: boolean, isHead: boolean): Promise<Response> {
  const body = allowIndexing
    ? [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /aدmin',
        'Disallow: /a%D8%AFmin',
        'Disallow: /checkout',
        'Disallow: /account',
        'Disallow: /order-result',
        'Disallow: /orders',
        'Disallow: /payment/mock',
        'Disallow: /track-order',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n')
    : 'User-agent: *\nDisallow: /\n';

  const headers: Record<string, string> = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
  };
  if (!allowIndexing) {
    headers['X-Robots-Tag'] = 'noindex, nofollow';
  }

  return new Response(isHead ? null : body, { status: 200, headers });
}

async function handleSitemapXml(
  origin: string,
  db: D1DatabaseLike,
  isHead: boolean
): Promise<Response> {
  await ensureProductPhase2Schema(db);

  const [categoriesRes, productsRes] = await Promise.all([
    db
      .prepare("SELECT DISTINCT category FROM products WHERE is_visible = 1 AND category != '' ORDER BY category ASC")
      .all<{ category: string }>(),
    db
      .prepare("SELECT slug, updated_at FROM products WHERE is_visible = 1 AND slug != '' ORDER BY updated_at DESC")
      .all<{ slug: string; updated_at: string | null }>(),
  ]);

  const entries: string[] = [];

  entries.push(
    [
      '  <url>',
      `    <loc>${escapeXml(`${origin}/`)}</loc>`,
      '    <changefreq>daily</changefreq>',
      '    <priority>1.0</priority>',
      '  </url>',
    ].join('\n')
  );

  for (const infoPath of ['/about', '/warranty', '/contact']) {
    entries.push(
      [
        '  <url>',
        `    <loc>${escapeXml(`${origin}${infoPath}`)}</loc>`,
        '    <changefreq>monthly</changefreq>',
        '    <priority>0.6</priority>',
        '  </url>',
      ].join('\n')
    );
  }

  for (const row of categoriesRes.results) {
    const cat = row.category?.trim();
    if (!cat) continue;
    const loc = `${origin}/?category=${encodeURIComponent(cat)}`;
    entries.push(
      [
        '  <url>',
        `    <loc>${escapeXml(loc)}</loc>`,
        '    <changefreq>daily</changefreq>',
        '    <priority>0.7</priority>',
        '  </url>',
      ].join('\n')
    );
  }

  for (const row of productsRes.results) {
    const slug = row.slug?.trim();
    if (!slug) continue;
    const loc = `${origin}/product/${encodeURIComponent(slug)}`;
    let lastmodTag = '';
    if (row.updated_at) {
      const parsedDate = new Date(row.updated_at);
      if (!Number.isNaN(parsedDate.getTime())) {
        lastmodTag = `\n    <lastmod>${escapeXml(parsedDate.toISOString())}</lastmod>`;
      }
    }
    entries.push(
      `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmodTag}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(isHead ? null : xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=1800',
    },
  });
}

function extractProductSlugForSsr(pathname: string): string | null {
  const match = pathname.match(/^\/product\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

async function handleProductPageSsr(opts: {
  pathname: string;
  origin: string;
  allowIndexing: boolean;
  db: D1DatabaseLike;
  env: ServerEnvConfig;
  getTemplateHtml: () => Promise<string>;
  isHead: boolean;
}): Promise<Response> {
  const slug = extractProductSlugForSsr(opts.pathname);
  const [templateHtml, detail] = await Promise.all([
    opts.getTemplateHtml(),
    slug ? queryPublicProductByIdOrSlug(opts.db, slug, opts.env.MEDIA_BASE_URL) : Promise.resolve(null),
  ]);

  if (!detail) {
    const headTags = buildHeadTagsHtml({
      title: `محصول یافت نشد | ${SITE_NAME}`,
      description: 'محصول مورد نظر در فروشگاه اگزو تک یافت نشد.',
      robotsContent: 'noindex, nofollow',
      ogType: 'website',
    });
    const html = injectSeoIntoHtml(templateHtml, headTags, buildNotFoundSsrBody());
    return buildHtmlResponse(html, 404, false, opts.isHead);
  }

  const { item: product } = detail;
  const canonicalUrl = `${opts.origin}/product/${encodeURIComponent(product.slug)}`;
  const title = product.seo_title.trim() || `قیمت و خرید ${product.name} | ${SITE_NAME}`;

  const rawDescription =
    product.seo_description.trim() ||
    truncateDescription(product.description) ||
    truncateDescription(
      `خرید و بررسی مشخصات ${product.name}${product.brand ? ` برند ${product.brand}` : ''}${
        product.warranty ? ` با ${product.warranty}` : ''
      } در فروشگاه تخصصی ${SITE_NAME}.`
    );

  const imageUrls = collectProductImageUrls(product, opts.origin);
  const primaryImage = imageUrls[0] ?? null;

  const offers: Record<string, unknown> = {
    '@type': 'Offer',
    url: canonicalUrl,
    itemCondition: 'https://schema.org/NewCondition',
    availability: mapSchemaAvailability(product.stock_status),
  };
  if (product.price_toman > 0) {
    offers.priceCurrency = 'IRR';
    offers.price = product.price_toman * 10;
  }

  const productSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    sku: product.id,
    url: canonicalUrl,
    description: rawDescription,
    offers,
  };
  if (imageUrls.length > 0) {
    productSchema.image = imageUrls;
  }
  if (product.brand.trim()) {
    productSchema.brand = {
      '@type': 'Brand',
      name: product.brand.trim(),
    };
  }

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'صفحه اصلی',
      item: `${opts.origin}/`,
    },
  ];
  if (product.category.trim()) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: product.category.trim(),
      item: `${opts.origin}/?category=${encodeURIComponent(product.category.trim())}`,
    });
  }
  breadcrumbItems.push({
    '@type': 'ListItem',
    position: breadcrumbItems.length + 1,
    name: product.name,
    item: canonicalUrl,
  });

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const robotsContent = opts.allowIndexing
    ? 'index, follow, max-image-preview:large'
    : 'noindex, nofollow';

  const headTags = buildHeadTagsHtml({
    title,
    description: rawDescription,
    robotsContent,
    canonicalUrl,
    ogType: 'product',
    ogUrl: canonicalUrl,
    ogImage: primaryImage,
    jsonLdBlocks: [productSchema, breadcrumbSchema],
  });

  const html = injectSeoIntoHtml(
    templateHtml,
    headTags,
    buildProductSsrBody(product, primaryImage)
  );
  return buildHtmlResponse(html, 200, opts.allowIndexing, opts.isHead);
}

async function handleHomePageSsr(opts: {
  url: URL;
  origin: string;
  allowIndexing: boolean;
  db: D1DatabaseLike;
  env: ServerEnvConfig;
  getTemplateHtml: () => Promise<string>;
  isHead: boolean;
}): Promise<Response> {
  const sp = opts.url.searchParams;
  const category = (sp.get('category') ?? '').trim();
  const brand = (sp.get('brand') ?? '').trim();
  const q = (sp.get('q') ?? sp.get('search') ?? '').trim();
  const sortRaw = (sp.get('sort') ?? '').trim();
  const pageRaw = (sp.get('page') ?? '').trim();
  const limitRaw = (sp.get('limit') ?? '').trim();
  const onlyAvailable = (sp.get('onlyAvailable') ?? sp.get('in_stock_only') ?? '').trim();
  const minPrice = (sp.get('minPrice') ?? '').trim();
  const maxPrice = (sp.get('maxPrice') ?? '').trim();
  const featured = (sp.get('featured') ?? '').trim();
  const action = (sp.get('action') ?? '').trim();

  const hasDuplicateOrSearchParams = Boolean(
    q || sortRaw || pageRaw || limitRaw || onlyAvailable || minPrice || maxPrice || featured || action
  );

  let title = DEFAULT_HOME_TITLE;
  let description = DEFAULT_HOME_DESCRIPTION;
  let heading = 'فروشگاه تخصصی سخت‌افزار، لپ‌تاپ و تجهیزات گیمینگ اگزو تک';
  let canonicalUrl = `${opts.origin}/`;

  if (!hasDuplicateOrSearchParams && category && !brand) {
    canonicalUrl = `${opts.origin}/?category=${encodeURIComponent(category)}`;
    title = `قیمت و خرید ${category} | ${SITE_NAME}`;
    description = `مشاهده لیست قیمت روز، مشخصات فنی و خرید انواع ${category} با گارانتی معتبر در فروشگاه تخصصی ${SITE_NAME}.`;
    heading = `خرید و قیمت ${category}`;
  } else if (!hasDuplicateOrSearchParams && brand && !category) {
    canonicalUrl = `${opts.origin}/?brand=${encodeURIComponent(brand)}`;
    title = `محصولات برند ${brand} | فروشگاه ${SITE_NAME}`;
    description = `لیست قیمت روز و مشخصات فنی محصولات سخت‌افزاری و گیمینگ برند ${brand} در فروشگاه ${SITE_NAME}.`;
    heading = `محصولات برند ${brand}`;
  } else if (category && brand) {
    title = `${category} برند ${brand} | ${SITE_NAME}`;
    description = `مشاهده لیست قیمت و خرید ${category} برند ${brand} در فروشگاه تخصصی ${SITE_NAME}.`;
    heading = `${category} برند ${brand}`;
  } else if (category) {
    title = `قیمت و خرید ${category} | ${SITE_NAME}`;
    description = `مشاهده لیست قیمت روز، مشخصات فنی و خرید انواع ${category} با گارانتی معتبر در فروشگاه تخصصی ${SITE_NAME}.`;
    heading = `خرید و قیمت ${category}`;
  } else if (brand) {
    title = `محصولات برند ${brand} | فروشگاه ${SITE_NAME}`;
    description = `لیست قیمت روز و مشخصات فنی محصولات سخت‌افزاری و گیمینگ برند ${brand} در فروشگاه ${SITE_NAME}.`;
    heading = `محصولات برند ${brand}`;
  } else if (q) {
    title = `جستجوی «${q}» | ${SITE_NAME}`;
    description = `نتایج جستجو برای ${q} در فروشگاه تخصصی سخت‌افزار و تجهیزات گیمینگ ${SITE_NAME}.`;
    heading = `نتایج جستجو برای «${q}»`;
  }

  const [templateHtml, siteSettings, catalogPreview] = await Promise.all([
    opts.getTemplateHtml(),
    getPublicSiteSettings(opts.db),
    queryPublicCatalog(
      opts.db,
      {
        page: 1,
        limit: 12,
        category: category || undefined,
        brand: brand || undefined,
        q: q || undefined,
      },
      opts.env.APP_ENV || 'production',
      opts.env.MEDIA_BASE_URL
    ),
  ]);

  const robotsContent = !opts.allowIndexing
    ? 'noindex, nofollow'
    : hasDuplicateOrSearchParams
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large';

  const headTags = buildHeadTagsHtml({
    title,
    description,
    robotsContent,
    canonicalUrl,
    ogType: 'website',
    ogUrl: canonicalUrl,
    jsonLdBlocks: [
      buildOrganizationJsonLd(opts.origin, siteSettings.storeContact),
      buildWebSiteJsonLd(opts.origin),
    ],
  });

  const ssrBody = buildHomeSsrBody({
    heading,
    description,
    categories: catalogPreview.facets.categories,
    products: catalogPreview.items,
  });

  const html = injectSeoIntoHtml(templateHtml, headTags, ssrBody);
  return buildHtmlResponse(
    html,
    200,
    opts.allowIndexing,
    opts.isHead,
    hasDuplicateOrSearchParams ? 'noindex, follow' : undefined
  );
}

async function handleInfoPageSsr(opts: {
  pathname: '/about' | '/contact' | '/warranty';
  origin: string;
  allowIndexing: boolean;
  db: D1DatabaseLike;
  getTemplateHtml: () => Promise<string>;
  isHead: boolean;
}): Promise<Response> {
  const [templateHtml, siteSettings] = await Promise.all([
    opts.getTemplateHtml(),
    getPublicSiteSettings(opts.db),
  ]);

  const canonicalUrl = `${opts.origin}${opts.pathname}`;
  const robotsContent = opts.allowIndexing
    ? 'index, follow, max-image-preview:large'
    : 'noindex, nofollow';
  const orgJsonLd = buildOrganizationJsonLd(opts.origin, siteSettings.storeContact);

  let title = '';
  let description = '';
  let pageSchemaType = 'WebPage';
  let noscriptHtml = '';

  if (opts.pathname === '/about') {
    title = `درباره ${SITE_NAME} | فروشگاه تخصصی سخت‌افزار و تجهیزات گیمینگ`;
    description =
      'آشنایی با فروشگاه تخصصی سخت‌افزار اگزو تک، استانداردهای اصالت کالا، قیمت‌گذاری شفاف و خدمات مشاوره خرید قطعات کامپیوتر و گیمینگ.';
    pageSchemaType = 'AboutPage';
    noscriptHtml = [
      `<div dir="rtl" class="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-4">`,
      `<nav aria-label="مسیر صفحه"><a href="/">فروشگاه اگزو تک</a> / <span>درباره اگزو تک</span></nav>`,
      `<main class="space-y-4">`,
      `<h1>درباره ${escapeHtml(SITE_NAME)}</h1>`,
      `<p>${escapeHtml(description)}</p>`,
      `<ul>`,
      `<li>تضمین اصالت و پلمپ معتبر قطعات سخت‌افزاری و لپ‌تاپ</li>`,
      `<li>قیمت‌گذاری شفاف و به‌روز با همگام‌سازی مستمر</li>`,
      `<li>مشاوره تخصصی اسمبل و بررسی سازگاری قطعات</li>`,
      `<li>بسته‌بندی ایمن و رهگیری مرسوله پستی</li>`,
      `</ul>`,
      `<p><a href="/warranty">شرایط گارانتی و ارسال</a> · <a href="/contact">تماس با ما</a></p>`,
      `</main>`,
      `</div>`,
    ].join('');
  } else if (opts.pathname === '/contact') {
    const contact = siteSettings.storeContact;
    title = `تماس با ${SITE_NAME} | مشاوره خرید و پشتیبانی سفارش‌ها`;
    description =
      'راه‌های ارتباطی مستقیم با فروشگاه تخصصی اگزو تک شامل تلفن فروش، ساعات پاسخ‌گویی، نشانی و پیام‌رسان‌های واتساپ و تلگرام.';
    pageSchemaType = 'ContactPage';
    const whatsappOk = /^https?:\/\//i.test(contact.whatsappUrl.trim());
    const telegramOk = /^https?:\/\//i.test(contact.telegramUrl.trim());
    noscriptHtml = [
      `<div dir="rtl" class="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-4">`,
      `<nav aria-label="مسیر صفحه"><a href="/">فروشگاه اگزو تک</a> / <span>تماس با ما</span></nav>`,
      `<main class="space-y-4">`,
      `<h1>تماس با ${escapeHtml(SITE_NAME)}</h1>`,
      contact.consultationNote ? `<p>${escapeHtml(contact.consultationNote)}</p>` : '',
      `<ul>`,
      contact.phone ? `<li>تلفن تماس: <span dir="ltr">${escapeHtml(contact.phone)}</span></li>` : '',
      contact.workingHours ? `<li>ساعات پاسخ‌گویی: ${escapeHtml(contact.workingHours)}</li>` : '',
      contact.address ? `<li>نشانی: ${escapeHtml(contact.address)}</li>` : '',
      whatsappOk
        ? `<li><a href="${escapeHtml(contact.whatsappUrl.trim())}">ارتباط در واتساپ</a></li>`
        : '',
      telegramOk
        ? `<li><a href="${escapeHtml(contact.telegramUrl.trim())}">ارتباط در تلگرام</a></li>`
        : '',
      `</ul>`,
      `<p><a href="/track-order">پیگیری وضعیت سفارش</a> · <a href="/warranty">شرایط گارانتی و ارسال</a></p>`,
      `</main>`,
      `</div>`,
    ].join('');
  } else {
    title = `شرایط گارانتی، تضمین اصالت کالا و نحوه ارسال | ${SITE_NAME}`;
    description =
      'بررسی شرایط گارانتی معتبر، مهلت ۷ روزه بررسی سلامت فنی، تضمین اصالت کالا و نحوه بسته‌بندی و ارسال سفارش‌ها در اگزو تک.';
    pageSchemaType = 'WebPage';
    const { shippingCostToman, freeShippingThresholdToman } = siteSettings.checkoutSettings;
    const shippingSummary =
      shippingCostToman <= 0
        ? 'ارسال سفارش‌ها در حال حاضر با تعرفه رایگان محاسبه می‌شود.'
        : freeShippingThresholdToman > 0
          ? `تعرفه ارسال پایه ${formatToman(shippingCostToman)} و برای سفارش‌های بالای ${formatToman(freeShippingThresholdToman)} رایگان است.`
          : `هزینه ارسال استاندارد ${formatToman(shippingCostToman)} است.`;
    noscriptHtml = [
      `<div dir="rtl" class="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-4">`,
      `<nav aria-label="مسیر صفحه"><a href="/">فروشگاه اگزو تک</a> / <span>شرایط گارانتی و ارسال</span></nav>`,
      `<main class="space-y-4">`,
      `<h1>شرایط گارانتی، تضمین اصالت کالا و نحوه ارسال</h1>`,
      `<section><h2>تضمین اصالت و پلمپ کالا</h2><p>تمامی قطعات سخت‌افزاری و لپ‌تاپ‌ها به‌صورت آکبند با شماره سریال معتبر و گارانتی شرکتی عرضه می‌شوند.</p></section>`,
      `<section><h2>شرایط گارانتی و مهلت تست ۷ روزه</h2><p>تمامی کالاها دارای پوشش گارانتی شرکتی درج‌شده در صفحه محصول و ۷ روز مهلت بررسی ایرادات کارخانه‌ای هستند.</p></section>`,
      `<section><h2>بسته‌بندی و نحوه ارسال</h2><p>${escapeHtml(shippingSummary)}</p></section>`,
      `<p><a href="/track-order">پیگیری سفارش</a> · <a href="/contact">تماس با ما</a></p>`,
      `</main>`,
      `</div>`,
    ].join('');
  }

  const pageSchema = {
    '@context': 'https://schema.org',
    '@type': pageSchemaType,
    name: title,
    description,
    url: canonicalUrl,
    inLanguage: 'fa-IR',
  };

  const headTags = buildHeadTagsHtml({
    title,
    description,
    robotsContent,
    canonicalUrl,
    ogType: 'website',
    ogUrl: canonicalUrl,
    jsonLdBlocks: [pageSchema, orgJsonLd],
  });

  const html = injectSeoIntoHtml(templateHtml, headTags, noscriptHtml);
  return buildHtmlResponse(html, 200, opts.allowIndexing, opts.isHead);
}

async function handlePrivateUtilityPageSsr(opts: {
  pathname: string;
  getTemplateHtml: () => Promise<string>;
  isHead: boolean;
}): Promise<Response> {
  const templateHtml = await opts.getTemplateHtml();

  let title = `فروشگاه ${SITE_NAME}`;
  let description = 'بخش اختصاصی حساب کاربری و پردازش سفارش در فروشگاه اگزو تک.';
  let heading = 'فروشگاه اگزو تک';

  switch (opts.pathname) {
    case '/checkout':
      title = `تکمیل سفارش و پرداخت | ${SITE_NAME}`;
      description = 'تکمیل اطلاعات ارسال، تایید پیش‌فاکتور و پرداخت امن سفارش در فروشگاه اگزو تک.';
      heading = 'تکمیل سفارش و پرداخت';
      break;
    case '/account':
      title = `حساب کاربری و سفارش‌ها | ${SITE_NAME}`;
      description = 'مدیریت اطلاعات پروفایل خریدار و مشاهده سابقه سفارش‌ها در اگزو تک.';
      heading = 'حساب کاربری و سفارش‌ها';
      break;
    case '/order-result':
      title = `نتیجه پرداخت سفارش | ${SITE_NAME}`;
      description = 'نمایش نتیجه تراکنش و کد پیگیری سفارش ثبت‌شده در اگزو تک.';
      heading = 'نتیجه پرداخت سفارش';
      break;
    case '/payment/mock':
      title = `درگاه پرداخت آزمایشی | ${SITE_NAME}`;
      description = 'شبیه‌ساز درگاه پرداخت آزمایشی برای بررسی فرآیند ثبت سفارش.';
      heading = 'درگاه پرداخت آزمایشی';
      break;
    case '/track-order':
      title = `پیگیری وضعیت سفارش | ${SITE_NAME}`;
      description = 'استعلام وضعیت آماده‌سازی، ارسال و کد رهگیری مرسوله پستی با کد سفارش و شماره موبایل.';
      heading = 'پیگیری وضعیت سفارش';
      break;
    case '/orders':
      title = `سفارش‌های من | ${SITE_NAME}`;
      description = 'مشاهده وضعیت سفارش‌های ثبت‌شده در فروشگاه اگزو تک.';
      heading = 'سفارش‌های من';
      break;
  }

  const headTags = buildHeadTagsHtml({
    title,
    description,
    robotsContent: 'noindex, nofollow',
    ogType: 'website',
  });

  const noscriptHtml = [
    `<div dir="rtl" class="mx-auto max-w-2xl px-4 sm:px-6 py-12 space-y-3">`,
    `<h1>${escapeHtml(heading)}</h1>`,
    `<p>${escapeHtml(description)}</p>`,
    `<p><a href="/">بازگشت به فروشگاه اگزو تک</a></p>`,
    `</div>`,
  ].join('');

  const html = injectSeoIntoHtml(templateHtml, headTags, noscriptHtml);
  return buildHtmlResponse(html, 200, false, opts.isHead, 'noindex, nofollow');
}

export async function handleSeoRequest(options: SeoRequestOptions): Promise<Response | null> {
  const { request, db, env, getTemplateHtml } = options;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return null;
  }

  const url = new URL(request.url);
  const pathname = url.pathname;
  if (!isSeoManagedPath(pathname)) {
    return null;
  }

  const normalizedPath = normalizeSeoPathname(pathname);
  const isHead = method === 'HEAD';
  const origin = resolvePublicOrigin(request, env.PUBLIC_SITE_URL);
  const allowIndexing = shouldAllowIndexing(origin, env.ALLOW_SEARCH_INDEXING);

  if (normalizedPath === '/robots.txt') {
    return handleRobotsTxt(origin, allowIndexing, isHead);
  }

  if (normalizedPath === '/sitemap.xml') {
    return handleSitemapXml(origin, db, isHead);
  }

  if (normalizedPath === '/product' || normalizedPath.startsWith('/product/')) {
    return handleProductPageSsr({
      pathname,
      origin,
      allowIndexing,
      db,
      env,
      getTemplateHtml,
      isHead,
    });
  }

  if (INFO_PATHS.has(normalizedPath)) {
    return handleInfoPageSsr({
      pathname: normalizedPath as '/about' | '/contact' | '/warranty',
      origin,
      allowIndexing,
      db,
      getTemplateHtml,
      isHead,
    });
  }

  if (PRIVATE_NOINDEX_PATHS.has(normalizedPath)) {
    return handlePrivateUtilityPageSsr({
      pathname: normalizedPath,
      getTemplateHtml,
      isHead,
    });
  }

  if (normalizedPath === '/') {
    return handleHomePageSsr({
      url,
      origin,
      allowIndexing,
      db,
      env,
      getTemplateHtml,
      isHead,
    });
  }

  return null;
}
