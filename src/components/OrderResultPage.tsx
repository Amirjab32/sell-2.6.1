import { ArrowRight, CheckCircle2, Package, RefreshCw, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTomanNumber, toPersianDigits } from '../lib/format';
import type { OrderRecord } from '../types/catalog';

interface OrderResultPageProps {
  customerSessionToken: string | null;
  onClearCart: () => void;
  onNavigateHome: () => void;
  onNavigateCheckout: () => void;
  onNavigateOrders: () => void;
}

function getFailureMessage(reason: string | null): string {
  switch (reason) {
    case 'cancelled':
      return 'پرداخت توسط شما لغو شد یا از درگاه بازگشت داده شد.';
    case 'verify_failed':
      return 'تایید تراکنش از سوی درگاه پرداخت انجام نشد. در صورت کسر وجه، مبلغ به‌صورت خودکار از سوی بانک بازگشت داده می‌شود.';
    case 'order_not_found':
      return 'سفارش متناظر با این تراکنش یافت نشد.';
    case 'authority_mismatch':
      return 'شناسه تراکنش با سفارش مطابقت ندارد.';
    default:
      return 'پرداخت سفارش تکمیل نشد. می‌توانید مجدداً از صفحه تسویه حساب اقدام کنید.';
  }
}

export function OrderResultPage({
  customerSessionToken,
  onClearCart,
  onNavigateHome,
  onNavigateCheckout,
  onNavigateOrders,
}: OrderResultPageProps) {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const status = params.get('status') === 'success' ? 'success' : 'failed';
  const orderCode = params.get('orderCode') ?? '';
  const refId = params.get('refId') ?? '';
  const reason = params.get('reason');

  const clearedRef = useRef(false);
  const [orderDetail, setOrderDetail] = useState<OrderRecord | null>(null);

  useEffect(() => {
    if (status === 'success' && !clearedRef.current) {
      clearedRef.current = true;
      onClearCart();
    }
  }, [status, onClearCart]);

  useEffect(() => {
    if (!orderCode) return;
    let active = true;
    const fetchOrderDetail = async () => {
      try {
        const headers: Record<string, string> = {};
        if (customerSessionToken) {
          headers['X-Customer-Session'] = customerSessionToken;
        }
        const res = await fetch(`/api/orders/${encodeURIComponent(orderCode)}`, {
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { order?: OrderRecord };
        if (active && json.order) {
          setOrderDetail(json.order);
        }
      } catch {
        // Optional enrichment when session cookie/token is active
      }
    };
    fetchOrderDetail();
    return () => {
      active = false;
    };
  }, [orderCode, customerSessionToken]);

  const isSuccess = status === 'success';

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 py-10 sm:py-14">
      <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-2xl border ${
              isSuccess
                ? 'bg-[var(--exo-accent-soft)] border-[var(--exo-accent-border)] text-[var(--exo-accent)]'
                : 'bg-[var(--exo-danger-bg)] border-[var(--exo-danger-border)] text-[var(--exo-danger-text)]'
            }`}
          >
            {isSuccess ? (
              <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
            ) : (
              <XCircle className="w-8 h-8" aria-hidden="true" />
            )}
          </div>

          <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)]">
            {isSuccess
              ? 'پرداخت شما با موفقیت انجام شد'
              : 'پرداخت سفارش انجام نشد'}
          </h1>

          <p className="text-xs sm:text-sm text-[var(--exo-text-body)] max-w-md leading-relaxed">
            {isSuccess
              ? 'سفارش شما ثبت و تایید گردید. همکاران ما مراحل آماده‌سازی و ارسال مرسوله را پیگیری خواهند کرد.'
              : getFailureMessage(reason)}
          </p>
        </div>

        <div className="rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] p-4 sm:p-5 space-y-2.5 text-xs sm:text-sm">
          {orderCode && (
            <div className="flex items-center justify-between">
              <span className="text-[var(--exo-text-muted)]">کد سفارش</span>
              <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums">
                {orderCode}
              </strong>
            </div>
          )}
          {refId && (
            <div className="flex items-center justify-between">
              <span className="text-[var(--exo-text-muted)]">کد رهگیری پرداخت</span>
              <strong dir="ltr" className="text-[var(--exo-accent-text)] tabular-nums">
                {refId}
              </strong>
            </div>
          )}
          {orderDetail && (
            <>
              <div className="flex items-center justify-between border-t border-[var(--exo-divider)] pt-2.5">
                <span className="text-[var(--exo-text-muted)]">گیرنده</span>
                <span className="font-medium text-[var(--exo-text-primary)]">
                  {orderDetail.recipient_name} · {orderDetail.city}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--exo-text-muted)]">مبلغ کل سفارش</span>
                <strong className="font-bold text-[var(--exo-text-primary)] tabular-nums">
                  {formatTomanNumber(orderDetail.total_toman)} تومان
                </strong>
              </div>
            </>
          )}
        </div>

        {orderDetail && orderDetail.items.length > 0 && (
          <div className="space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--exo-text-muted)]">اقلام سفارش</h2>
            <div className="divide-y divide-[var(--exo-divider)] rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4">
              {orderDetail.items.map((item) => (
                <div
                  key={item.productId}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div dir="auto" className="font-semibold text-[var(--exo-text-primary)] truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                      {toPersianDigits(item.quantity)} عدد
                    </div>
                  </div>
                  <div className="font-bold text-[var(--exo-text-primary)] tabular-nums shrink-0">
                    {formatTomanNumber(item.lineTotalToman)} تومان
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {!isSuccess && (
            <button
              type="button"
              onClick={onNavigateCheckout}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--exo-accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>تلاش مجدد برای پرداخت</span>
            </button>
          )}
          <button
            type="button"
            onClick={onNavigateOrders}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-5 py-2.5 text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            <Package className="w-4 h-4" aria-hidden="true" />
            <span>مشاهده سفارش‌های من</span>
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-5 py-2.5 text-sm font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>بازگشت به فروشگاه</span>
          </button>
        </div>
      </div>
    </div>
  );
}
