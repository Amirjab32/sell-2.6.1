import { CheckCircle2, PhoneCall, ShieldCheck, XCircle } from 'lucide-react';
import { formatTomanParts, getStockMeta } from '../lib/format';
import type { PublicProduct } from '../types/catalog';
import { ProductImage } from './ProductImage';

interface ProductCardProps {
  product: PublicProduct;
  onNavigateProduct: (slug: string) => void;
  variant?: 'default' | 'featuredDark';
}

export function ProductCard({
  product,
  onNavigateProduct,
  variant = 'default',
}: ProductCardProps) {
  const stockMeta = getStockMeta(product.stock_status);
  const priceParts = formatTomanParts(product.price_toman);
  const isFeaturedDark = variant === 'featuredDark';

  const StockIcon =
    product.stock_status === 'in_stock'
      ? CheckCircle2
      : product.stock_status === 'call'
        ? PhoneCall
        : XCircle;

  const stockColorClass = isFeaturedDark
    ? product.stock_status === 'in_stock'
      ? 'text-emerald-400'
      : product.stock_status === 'call'
        ? 'text-amber-300'
        : 'text-slate-400'
    : product.stock_status === 'in_stock'
      ? 'text-[var(--exo-accent-text)]'
      : product.stock_status === 'call'
        ? 'text-[var(--exo-amber-text)]'
        : 'text-[var(--exo-text-muted)]';

  const shortStockLabel =
    product.stock_status === 'in_stock'
      ? 'موجود'
      : product.stock_status === 'call'
        ? 'استعلام قیمت'
        : stockMeta.label;

  return (
    <a
      href={`/product/${encodeURIComponent(product.slug)}`}
      onClick={(e) => {
        if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          onNavigateProduct(product.slug);
        }
      }}
      data-testid="product-card"
      className={
        isFeaturedDark
          ? 'group flex flex-col h-full rounded-xl bg-[#192233] border border-[#28354D] overflow-hidden shadow-[0_6px_18px_rgba(2,6,23,0.35)] hover:border-emerald-400/70 hover:shadow-[0_12px_28px_-8px_rgba(2,6,23,0.6),0_0_18px_rgba(16,185,129,0.16)] hover:-translate-y-0.5 transition-[transform,border-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-emerald-400'
          : 'group flex flex-col h-full rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] overflow-hidden shadow-[var(--exo-card-shadow)] hover:border-[var(--exo-accent-border)] hover:shadow-[var(--exo-card-shadow-hover)] hover:-translate-y-0.5 transition-[transform,border-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-[var(--exo-accent)]'
      }
    >
      {/* Image Stage: Light uses #F3F6FA + mix-blend-multiply; Dark & FeaturedDark keep crisp #F8FAFC rounded box without multiply */}
      {isFeaturedDark ? (
        <div className="p-3 pb-0">
          <div className="aspect-square w-full rounded-xl bg-[#EEF2F6] p-3.5 flex items-center justify-center overflow-hidden">
            <ProductImage
              src={product.image_url}
              alt={product.image_alt || product.name}
              blendMode="none"
              className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
            />
          </div>
        </div>
      ) : (
        <div className="aspect-square w-full bg-[var(--exo-surface)] dark:p-2.5 border-b border-[var(--exo-divider)] flex items-center justify-center overflow-hidden">
          <div className="w-full h-full bg-[var(--exo-image-bg)] p-4 dark:p-3.5 dark:rounded-lg flex items-center justify-center overflow-hidden">
            <ProductImage
              src={product.image_url}
              alt={product.image_alt || product.name}
              className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
            />
          </div>
        </div>
      )}

      {/* Card Content */}
      <div className="flex flex-1 flex-col p-4">
        {/* Subtle Brand + Compact Stock Status */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span
            className={`font-medium truncate ${
              isFeaturedDark ? 'text-slate-400' : 'text-[var(--exo-text-muted)]'
            }`}
          >
            {product.brand || product.category}
          </span>
          <span className={`inline-flex items-center gap-1 font-medium shrink-0 ${stockColorClass}`}>
            <StockIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{shortStockLabel}</span>
          </span>
        </div>

        {/* 2-Line Clamped Title with Full Hover Tooltip */}
        <h3
          dir="auto"
          title={product.name}
          className={`mt-2 text-sm font-semibold leading-6 line-clamp-2 min-h-[3rem] transition-colors ${
            isFeaturedDark
              ? 'text-slate-100 group-hover:text-emerald-300'
              : 'text-[var(--exo-text-primary)] group-hover:text-[var(--exo-accent-text)]'
          }`}
        >
          {product.name}
        </h3>

        {/* Single Short Warranty Line */}
        <div
          className={`mt-2 min-h-[1.25rem] flex items-center gap-1.5 text-xs ${
            isFeaturedDark ? 'text-slate-400' : 'text-[var(--exo-text-muted)]'
          }`}
        >
          {product.warranty ? (
            <>
              <ShieldCheck
                className={`w-3.5 h-3.5 shrink-0 ${
                  isFeaturedDark ? 'text-emerald-400/80' : 'text-[var(--exo-text-muted)]'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">{product.warranty}</span>
            </>
          ) : (
            <span className="truncate opacity-80">{product.category}</span>
          )}
        </div>

        {/* Bottom-Aligned Toman Price */}
        <div
          className={`mt-auto pt-3 border-t flex items-baseline justify-end gap-1 ${
            isFeaturedDark ? 'border-[#253145]' : 'border-[var(--exo-divider)]'
          }`}
        >
          {product.stock_status === 'out_of_stock' ? (
            <span
              className={`text-sm font-semibold ${
                isFeaturedDark ? 'text-slate-400' : 'text-[var(--exo-text-muted)]'
              }`}
            >
              ناموجود
            </span>
          ) : product.stock_status === 'call' && product.price_toman <= 0 ? (
            <span
              className={`text-sm font-semibold ${
                isFeaturedDark ? 'text-amber-300' : 'text-[var(--exo-amber-text)]'
              }`}
            >
              تماس بگیرید
            </span>
          ) : (
            <div className="tabular-nums text-left">
              <span
                className={`text-base sm:text-[17px] font-extrabold ${
                  isFeaturedDark ? 'text-white' : 'text-[var(--exo-text-primary)]'
                }`}
              >
                {priceParts.value}
              </span>
              {priceParts.unit && (
                <span
                  className={`text-xs font-medium mr-1 ${
                    isFeaturedDark ? 'text-slate-400' : 'text-[var(--exo-text-muted)]'
                  }`}
                >
                  {priceParts.unit}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </a>
  );
}
