import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Headset,
  MessageCircle,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatSyncTimestamp, formatTomanParts, getStockMeta, toPersianDigits } from '../lib/format';
import { getProductGallery } from '../lib/image';
import type { ProductDetailResponse, PublicProduct, SiteSettings } from '../types/catalog';
import { ProductCard } from './ProductCard';
import { ProductImage } from './ProductImage';
import { ErrorState } from './States';

interface ProductDetailPageProps {
  slug: string;
  onNavigateHome: () => void;
  onNavigateCategory: (category: string) => void;
  onNavigateBrand?: (brand: string) => void;
  onNavigateProduct: (slug: string) => void;
  onOpenOrderInquiry: (product: PublicProduct) => void;
  onAddToCart?: (product: PublicProduct) => void;
  cartQuantity?: number;
  onOpenCart?: () => void;
  onSiteSettingsLoaded?: (settings: SiteSettings) => void;
}

export function ProductDetailPage({
  slug,
  onNavigateHome,
  onNavigateCategory,
  onNavigateBrand,
  onNavigateProduct,
  onOpenOrderInquiry,
  onAddToCart,
  cartQuantity = 0,
  onOpenCart,
  onSiteSettingsLoaded,
}: ProductDetailPageProps) {
  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadProduct = async () => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    setSelectedImageIdx(0);
    try {
      const res = await fetch(`/api/catalog/${encodeURIComponent(slug)}`);
      if (res.status === 404) {
        setNotFound(true);
        setData(null);
        return;
      }
      if (!res.ok) {
        throw new Error('امکان دریافت اطلاعات محصول وجود ندارد.');
      }
      const json = (await res.json()) as ProductDetailResponse;
      setData(json);
      if (json.siteSettings) {
        onSiteSettingsLoaded?.(json.siteSettings);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای غیرمنتظره در دریافت محصول');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    loadProduct();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (notFound) {
      document.title = 'محصول یافت نشد | اگزو تک';
      return;
    }
    if (!data?.item) return;
    const metaDescEl = document.querySelector('meta[name="description"]');
    const prevDesc = metaDescEl?.getAttribute('content') ?? '';

    const nextTitle =
      data.item.seo_title?.trim() || `قیمت و خرید ${data.item.name} | اگزو تک`;
    document.title = nextTitle;

    const nextDesc =
      data.item.seo_description?.trim() ||
      data.item.description?.replace(/\s+/g, ' ').trim().slice(0, 155) ||
      prevDesc;
    if (metaDescEl && nextDesc) {
      metaDescEl.setAttribute('content', nextDesc);
    }
  }, [data, notFound]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6 animate-pulse">
        <div className="h-4 w-56 rounded bg-[var(--exo-surface-2)]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 aspect-square rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)]" />
          <div className="lg:col-span-5 rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-6 space-y-4">
            <div className="h-4 w-32 rounded bg-[var(--exo-surface-2)]" />
            <div className="h-6 w-full rounded bg-[var(--exo-surface-2)]" />
            <div className="h-4 w-44 rounded bg-[var(--exo-surface-2)]" />
            <div className="h-24 w-full rounded bg-[var(--exo-surface-2)] mt-4" />
          </div>
          <div className="lg:col-span-3 rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-6 space-y-4">
            <div className="h-4 w-24 rounded bg-[var(--exo-surface-2)]" />
            <div className="h-8 w-40 rounded bg-[var(--exo-surface-2)]" />
            <div className="h-11 w-full rounded-xl bg-[var(--exo-surface-2)]" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center">
        <div className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-10">
          <h1 className="text-xl font-bold text-[var(--exo-text-primary)]">محصول مورد نظر یافت نشد</h1>
          <p className="mt-2 text-sm text-[var(--exo-text-muted)]">
            ممکن است این کالا از ویترین فروشگاه خارج شده یا آدرس آن تغییر کرده باشد.
          </p>
          <button
            type="button"
            onClick={onNavigateHome}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[var(--exo-accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>بازگشت به صفحه اصلی</span>
          </button>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12">
        <ErrorState message={error || 'خطا در بارگذاری محصول'} onRetry={loadProduct} />
      </div>
    );
  }

  const { item: product, related, lastSyncedAt } = data;
  const gallery = getProductGallery(product.image_url, product.gallery_images);
  const activeImage = gallery[selectedImageIdx] ?? gallery[0];
  const stockMeta = getStockMeta(product.stock_status);
  const priceParts = formatTomanParts(product.price_toman);
  const keyHighlights = product.specs.slice(0, 4);

  const StockIcon =
    product.stock_status === 'in_stock'
      ? CheckCircle2
      : product.stock_status === 'call'
        ? PhoneCall
        : XCircle;

  const stockColorClass =
    product.stock_status === 'in_stock'
      ? 'text-[var(--exo-accent-text)]'
      : product.stock_status === 'call'
        ? 'text-[var(--exo-amber-text)]'
        : 'text-[var(--exo-text-muted)]';

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 sm:py-8 space-y-10">
      {/* Crawlable Breadcrumb: Home > Category > Brand (if present) > Product */}
      <nav
        aria-label="مسیر صفحه"
        className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[var(--exo-text-muted)]"
      >
        <a
          href="/"
          onClick={(e) => {
            if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onNavigateHome();
            }
          }}
          className="hover:text-[var(--exo-accent-text)] transition-colors"
        >
          خانه
        </a>
        {product.category && (
          <>
            <span aria-hidden="true">/</span>
            <a
              href={`/?category=${encodeURIComponent(product.category)}`}
              onClick={(e) => {
                if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigateCategory(product.category);
                }
              }}
              className="hover:text-[var(--exo-accent-text)] transition-colors"
            >
              {product.category}
            </a>
          </>
        )}
        {product.brand && (
          <>
            <span aria-hidden="true">/</span>
            <a
              href={`/?brand=${encodeURIComponent(product.brand)}`}
              onClick={(e) => {
                if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  if (onNavigateBrand) {
                    onNavigateBrand(product.brand);
                  } else {
                    onNavigateCategory(product.category);
                  }
                }
              }}
              className="hover:text-[var(--exo-accent-text)] transition-colors"
            >
              {product.brand}
            </a>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span
          aria-current="page"
          dir="auto"
          className="text-[var(--exo-text-primary)] font-medium truncate max-w-xs sm:max-w-lg"
        >
          {product.name}
        </span>
      </nav>

      {/* Standard 3-Column Desktop Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Right Column: Image Gallery */}
        <div className="lg:col-span-4 space-y-3">
          <div className="aspect-square w-full rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-3 sm:p-4 overflow-hidden flex items-center justify-center">
            <div className="w-full h-full rounded-lg bg-[var(--exo-image-bg)] p-4 flex items-center justify-center overflow-hidden">
              <ProductImage
                src={activeImage}
                alt={product.image_alt || product.name}
                eager
                className="h-full w-full object-contain"
              />
            </div>
          </div>

          {gallery.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {gallery.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setSelectedImageIdx(idx)}
                  aria-label={`نمایش تصویر ${idx + 1} از ${product.name}`}
                  aria-current={idx === selectedImageIdx ? 'true' : undefined}
                  className={`h-16 w-16 shrink-0 rounded-lg bg-[var(--exo-image-bg)] border p-1.5 overflow-hidden transition-colors cursor-pointer ${
                    idx === selectedImageIdx
                      ? 'border-[var(--exo-accent)] ring-1 ring-[var(--exo-accent)]'
                      : 'border-[var(--exo-border)] hover:border-[var(--exo-accent-border)]'
                  }`}
                >
                  <ProductImage
                    src={imgUrl}
                    alt={`${product.name} - نمای ${idx + 1}`}
                    className="h-full w-full object-contain"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Center Column: Title, Highlights, Specs Table & Description */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--exo-text-muted)]">
              {product.brand && (
                <>
                  <span className="font-semibold text-[var(--exo-accent-text)]">{product.brand}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{product.category}</span>
            </div>

            <h1
              dir="auto"
              className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)] leading-relaxed"
            >
              {product.name}
            </h1>

            {product.warranty && (
              <div className="pt-3 border-t border-[var(--exo-divider)] flex items-center gap-2 text-xs sm:text-sm text-[var(--exo-text-body)]">
                <ShieldCheck className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                <span>گارانتی: {product.warranty}</span>
              </div>
            )}

            {/* Key Highlights Summary */}
            {keyHighlights.length > 0 && (
              <div className="pt-3 border-t border-[var(--exo-divider)] space-y-2.5">
                <h2 className="text-xs font-bold text-[var(--exo-text-muted)]">ویژگی‌های کلیدی</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {keyHighlights.map((spec, idx) => (
                    <div
                      key={`${spec.label}-${idx}`}
                      className="rounded-lg bg-[var(--exo-surface-2)] border border-[var(--exo-border)] px-3 py-2 text-xs"
                    >
                      <div className="text-[var(--exo-text-muted)] truncate">{spec.label}</div>
                      <div className="mt-0.5 font-semibold text-[var(--exo-text-primary)] truncate tabular-nums">
                        {spec.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Zebra-Striped Technical Specifications Table */}
          <section className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--exo-text-primary)] border-b border-[var(--exo-divider)] pb-3">
              مشخصات فنی
            </h2>
            {product.specs.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-[var(--exo-border)]">
                <table className="w-full text-xs sm:text-sm text-right">
                  <tbody className="divide-y divide-[var(--exo-divider)]">
                    {product.specs.map((spec, idx) => (
                      <tr
                        key={`${spec.label}-${idx}`}
                        className={
                          idx % 2 === 0
                            ? 'bg-[var(--exo-zebra-even)]'
                            : 'bg-[var(--exo-zebra-odd)]'
                        }
                      >
                        <th
                          scope="row"
                          className="w-2/5 px-3.5 py-2.5 font-medium text-[var(--exo-text-muted)] align-top"
                        >
                          {spec.label}
                        </th>
                        <td className="px-3.5 py-2.5 font-medium text-[var(--exo-text-primary)] tabular-nums">
                          {spec.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-[var(--exo-text-muted)]">
                مشخصات فنی تفصیلی برای این کالا ثبت نشده است. برای اطلاعات بیشتر با مشاوران فروش تماس بگیرید.
              </p>
            )}
          </section>

          {/* Product Description */}
          {product.description && (
            <section className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-3">
              <h2 className="text-base font-bold text-[var(--exo-text-primary)] border-b border-[var(--exo-divider)] pb-3">
                معرفی و توضیحات محصول
              </h2>
              <p className="text-xs sm:text-sm text-[var(--exo-text-body)] leading-7 whitespace-pre-line">
                {product.description}
              </p>
            </section>
          )}
        </div>

        {/* Left Sticky Column: Price, CTA, Copy Link & 3 Trust Points */}
        <aside className="lg:col-span-3 lg:sticky lg:top-20">
          <div className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4">
            <div className={`flex items-center gap-2 text-sm font-semibold ${stockColorClass}`}>
              <StockIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{stockMeta.label}</span>
            </div>

            <div className="pt-3 border-t border-[var(--exo-divider)] space-y-1">
              <div className="text-xs text-[var(--exo-text-muted)]">قیمت فروش</div>
              {product.stock_status === 'out_of_stock' ? (
                <div className="text-xl font-bold text-[var(--exo-text-muted)]">ناموجود</div>
              ) : (
                <div className="tabular-nums">
                  <span className="text-2xl font-extrabold text-[var(--exo-text-primary)]">
                    {priceParts.value}
                  </span>
                  {priceParts.unit && (
                    <span className="text-xs font-medium text-[var(--exo-text-muted)] mr-1.5">
                      {priceParts.unit}
                    </span>
                  )}
                </div>
              )}
              {lastSyncedAt && (
                <div className="text-[11px] text-[var(--exo-text-muted)] pt-0.5 tabular-nums">
                  به‌روزرسانی: {formatSyncTimestamp(lastSyncedAt)}
                </div>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              {product.stock_status === 'in_stock' && product.price_toman > 0 && onAddToCart ? (
                <>
                  <button
                    type="button"
                    onClick={() => onAddToCart(product)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-3 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
                  >
                    <ShoppingCart className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {cartQuantity > 0
                        ? `افزودن مجدد (${toPersianDigits(cartQuantity)} در سبد)`
                        : 'افزودن به سبد خرید'}
                    </span>
                  </button>

                  {cartQuantity > 0 && onOpenCart && (
                    <button
                      type="button"
                      onClick={onOpenCart}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--exo-accent-text)] hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                      <span>مشاهده سبد خرید و تسویه حساب</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenOrderInquiry(product)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] hover:bg-[var(--exo-surface)] transition-colors cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
                    <span>مشاوره و پیگیری در واتساپ/تلگرام</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenOrderInquiry(product)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-3 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  <span>استعلام موجودی و ثبت سفارش</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyLink}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] hover:bg-[var(--exo-surface)] transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
                    <span className="text-[var(--exo-accent-text)]">لینک محصول کپی شد</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" aria-hidden="true" />
                    <span>کپی لینک محصول</span>
                  </>
                )}
              </button>
            </div>

            {/* 3 Concise Trust Points */}
            <div className="pt-3 border-t border-[var(--exo-divider)] space-y-2.5 text-xs text-[var(--exo-text-body)]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                <span>تضمین اصالت و سلامت کالا</span>
              </div>
              <div className="flex items-center gap-2">
                <Headset className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                <span>مشاوره تخصصی انتخاب قطعه</span>
              </div>
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                <span>به‌روزرسانی هفتگی قیمت و موجودی</span>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Related In-Category Products */}
      {related.length > 0 && (
        <section className="space-y-4 pt-6 border-t border-[var(--exo-border)]">
          <h2 className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
            محصولات مرتبط در {product.category}
          </h2>
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              related.length > 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
            } gap-4`}
          >
            {related.map((rel) => (
              <ProductCard
                key={rel.id}
                product={rel}
                onNavigateProduct={onNavigateProduct}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
