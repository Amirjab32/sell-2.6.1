import { AlertCircle, CheckCircle2, CreditCard, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatTomanNumber, toPersianDigits } from '../lib/format';

interface MockPaymentInfo {
  orderCode: string;
  status: string;
  subtotalToman: number;
  shippingToman: number;
  totalToman: number;
  itemsCount: number;
  customerEmail: string;
}

interface MockPaymentPageProps {
  onNavigateHome: () => void;
}

export function MockPaymentPage({ onNavigateHome }: MockPaymentPageProps) {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const orderCode = params.get('orderCode') ?? '';
  const authority = params.get('authority') ?? '';

  const [info, setInfo] = useState<MockPaymentInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadInfo = async () => {
      if (!orderCode || !authority) {
        setError('اطلاعات تراکنش آزمایشی ناقص است.');
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(
          `/api/payment/mock-info?orderCode=${encodeURIComponent(orderCode)}&authority=${encodeURIComponent(authority)}`
        );
        const json = (await res.json().catch(() => ({}))) as {
          info?: MockPaymentInfo;
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !json.info) {
          setError(json.error || 'تراکنش آزمایشی یافت نشد.');
        } else {
          setInfo(json.info);
        }
      } catch {
        if (active) setError('خطا در دریافت اطلاعات تراکنش.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadInfo();
    return () => {
      active = false;
    };
  }, [orderCode, authority]);

  return (
    <div className="mx-auto max-w-lg px-4 sm:px-6 py-12">
      <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3 border-b border-[var(--exo-divider)] pb-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--exo-accent-soft)] text-[var(--exo-accent)] shrink-0">
            <CreditCard className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-[var(--exo-text-primary)]">
              درگاه پرداخت آزمایشی اگزو تک
            </h1>
            <p className="text-xs text-[var(--exo-text-muted)] mt-0.5">
              حالت تست داخلی (بدون اتصال به شبکه بانکی واقعی)
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-5 w-48 rounded bg-[var(--exo-surface-2)]" />
            <div className="h-16 w-full rounded-xl bg-[var(--exo-surface-2)]" />
            <div className="h-11 w-full rounded-xl bg-[var(--exo-surface-2)]" />
          </div>
        ) : error || !info ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] p-4 text-xs sm:text-sm text-[var(--exo-danger-text)] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error || 'تراکنش معتبر نیست.'}</span>
            </div>
            <button
              type="button"
              onClick={onNavigateHome}
              className="w-full rounded-xl bg-[var(--exo-accent)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
            >
              بازگشت به فروشگاه
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] p-4 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[var(--exo-text-muted)]">شماره سفارش</span>
                <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums">
                  {info.orderCode}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--exo-text-muted)]">تعداد اقلام</span>
                <span className="text-[var(--exo-text-primary)] tabular-nums">
                  {toPersianDigits(info.itemsCount)} عدد
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--exo-divider)] pt-2.5">
                <span className="font-semibold text-[var(--exo-text-primary)]">مبلغ قابل پرداخت</span>
                <strong className="text-base font-extrabold text-[var(--exo-accent-text)] tabular-nums">
                  {formatTomanNumber(info.totalToman)} تومان
                </strong>
              </div>
            </div>

            <form method="POST" action="/api/payment/mock-complete" className="space-y-3">
              <input type="hidden" name="orderCode" value={orderCode} />
              <input type="hidden" name="authority" value={authority} />

              <button
                type="submit"
                name="action"
                value="success"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-3 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>پرداخت موفق</span>
              </button>

              <button
                type="submit"
                name="action"
                value="cancel"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--exo-danger-text)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <XCircle className="w-4 h-4" aria-hidden="true" />
                <span>انصراف</span>
              </button>
            </form>

            <div className="flex items-center gap-2 text-[11px] text-[var(--exo-text-muted)] pt-1">
              <ShieldCheck className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
              <span>پس از انتخاب هر گزینه، نتیجه به‌صورت خودکار در سرور تایید و ثبت می‌شود.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
