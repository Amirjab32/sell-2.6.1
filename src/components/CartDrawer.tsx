import { ArrowLeft, Minus, Plus, ShoppingBag, ShoppingCart, Trash2, X } from 'lucide-react';
import { useEffect } from 'react';
import { calculateShippingToman, formatTomanNumber, toPersianDigits } from '../lib/format';
import { getCartSubtotalToman, getCartTotalCount, MAX_ITEM_QUANTITY } from '../lib/cart';
import type { CartItem, CheckoutSettings } from '../types/catalog';
import { ProductImage } from './ProductImage';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  checkoutSettings: CheckoutSettings;
  onClose: () => void;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onRemoveItem: (productId: string) => void;
  onNavigateProduct: (slug: string) => void;
  onProceedToCheckout: () => void;
}

export function CartDrawer({
  isOpen,
  items,
  checkoutSettings,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onNavigateProduct,
  onProceedToCheckout,
}: CartDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const totalCount = getCartTotalCount(items);
  const subtotalToman = getCartSubtotalToman(items);
  const shippingToman = items.length > 0 ? calculateShippingToman(subtotalToman, checkoutSettings) : 0;
  const remainingForFreeShipping =
    checkoutSettings.shippingCostToman > 0 &&
    checkoutSettings.freeShippingThresholdToman > 0 &&
    subtotalToman < checkoutSettings.freeShippingThresholdToman
      ? checkoutSettings.freeShippingThresholdToman - subtotalToman
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={onClose}
    >
      <aside
        className="relative flex h-full w-full max-w-md flex-col bg-[var(--exo-surface)] border-r border-[var(--exo-border)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--exo-divider)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingCart className="w-5 h-5 text-[var(--exo-accent)]" aria-hidden="true" />
            <h2 id="cart-drawer-title" className="text-base font-bold text-[var(--exo-text-primary)]">
              سبد خرید
            </h2>
            {totalCount > 0 && (
              <span className="text-xs font-medium text-[var(--exo-text-muted)] tabular-nums">
                · {toPersianDigits(totalCount)} کالا
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن سبد خرید"
            className="rounded-lg p-1.5 text-[var(--exo-text-muted)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] text-[var(--exo-text-muted)] mb-4">
              <ShoppingBag className="w-7 h-7" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-[var(--exo-text-primary)]">سبد خرید شما خالی است</h3>
            <p className="mt-1.5 text-xs sm:text-sm text-[var(--exo-text-muted)] leading-relaxed max-w-xs">
              کالاهای موجود در انبار را از کاتالوگ انتخاب کنید و به سبد خرید بیفزایید.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-6 rounded-xl bg-[var(--exo-accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
            >
              بازگشت به فروشگاه
            </button>
          </div>
        ) : (
          <>
            {remainingForFreeShipping > 0 && (
              <div className="border-b border-[var(--exo-divider)] bg-[var(--exo-accent-soft)] px-5 py-2.5 text-xs text-[var(--exo-accent-text)] tabular-nums">
                تا ارسال رایگان، {formatTomanNumber(remainingForFreeShipping)} تومان دیگر به سبد خرید اضافه کنید.
              </div>
            )}

            <div className="flex-1 overflow-y-auto mini-scrollbar divide-y divide-[var(--exo-divider)] px-5">
              {items.map((item) => (
                <div key={item.productId} className="py-4 flex gap-3.5 items-start">
                  <a
                    href={`/product/${encodeURIComponent(item.slug)}`}
                    onClick={(e) => {
                      if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        onClose();
                        onNavigateProduct(item.slug);
                      }
                    }}
                    className="h-18 w-18 shrink-0 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-image-bg)] p-1.5 flex items-center justify-center overflow-hidden"
                  >
                    <ProductImage
                      src={item.image_url}
                      alt={item.name}
                      className="h-full w-full object-contain"
                    />
                  </a>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div>
                      <a
                        href={`/product/${encodeURIComponent(item.slug)}`}
                        onClick={(e) => {
                          if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            onClose();
                            onNavigateProduct(item.slug);
                          }
                        }}
                        dir="auto"
                        className="block text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:text-[var(--exo-accent-text)] transition-colors line-clamp-2 leading-6"
                      >
                        {item.name}
                      </a>
                      {(item.brand || item.category) && (
                        <div className="mt-0.5 text-[11px] text-[var(--exo-text-muted)] truncate">
                          {item.brand ? `${item.brand} · ` : ''}
                          {item.category}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)]">
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.productId, item.quantity + 1)}
                          disabled={item.quantity >= MAX_ITEM_QUANTITY}
                          aria-label={`افزایش تعداد ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center text-[var(--exo-text-body)] hover:text-[var(--exo-accent-text)] disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <span className="min-w-7 text-center text-xs font-bold text-[var(--exo-text-primary)] tabular-nums">
                          {toPersianDigits(item.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.productId, item.quantity - 1)}
                          aria-label={`کاهش تعداد ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center text-[var(--exo-text-body)] hover:text-[var(--exo-danger-text)] cursor-pointer"
                        >
                          {item.quantity <= 1 ? (
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="text-left tabular-nums">
                          <div className="text-xs sm:text-sm font-bold text-[var(--exo-text-primary)]">
                            {formatTomanNumber(item.price_toman * item.quantity)}
                            <span className="text-[11px] font-normal text-[var(--exo-text-muted)] mr-1">
                              تومان
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.productId)}
                          aria-label={`حذف ${item.name} از سبد خرید`}
                          className="rounded-lg p-1.5 text-[var(--exo-text-muted)] hover:bg-[var(--exo-danger-bg)] hover:text-[var(--exo-danger-text)] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Footer Summary */}
            <div className="border-t border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-5 py-4 space-y-3">
              <div className="space-y-1.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between text-[var(--exo-text-body)]">
                  <span>جمع کل کالاها</span>
                  <span className="font-bold text-[var(--exo-text-primary)] tabular-nums">
                    {formatTomanNumber(subtotalToman)} تومان
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[var(--exo-text-muted)]">
                  <span>هزینه ارسال برآوردی</span>
                  <span className="tabular-nums">
                    {shippingToman === 0
                      ? 'رایگان'
                      : `${formatTomanNumber(shippingToman)} تومان`}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onProceedToCheckout();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-3 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
              >
                <span>ادامه و تسویه حساب</span>
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
