import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Package,
  PackageCheck,
  Search,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatSyncTimestamp,
  formatTomanNumber,
  getOrderStatusMeta,
  toAsciiDigits,
  toPersianDigits,
} from '../lib/format';
import type { OrderStatus, PublicTrackedOrder } from '../types/catalog';

interface OrderTrackPageProps {
  onNavigateHome: () => void;
  onNavigateAccount: () => void;
}

function getStatusColorClass(status: OrderStatus): string {
  const meta = getOrderStatusMeta(status);
  if (meta.tone === 'emerald') return 'text-[var(--exo-accent-text)]';
  if (meta.tone === 'amber') return 'text-[var(--exo-amber-text)]';
  if (meta.tone === 'rose') return 'text-[var(--exo-danger-text)]';
  return 'text-[var(--exo-text-muted)]';
}

export function OrderTrackPage({
  onNavigateHome,
  onNavigateAccount,
}: OrderTrackPageProps) {
  const initialParams =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const initialOrderCode = initialParams.get('orderCode') ?? '';
  const initialPhone = initialParams.get('phone') ?? '';

  const [orderCode, setOrderCode] = useState(initialOrderCode);
  const [phone, setPhone] = useState(initialPhone);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<PublicTrackedOrder | null>(null);

  const runTrackQuery = useCallback(async (rawCode: string, rawPhone: string) => {
    const cleanCode = toAsciiDigits(rawCode).trim().toUpperCase();
    const cleanPhone = toAsciiDigits(rawPhone).replace(/[\s\-().]/g, '');

    if (!cleanCode || !cleanPhone) {
      setError('لطفاً کد سفارش و شماره موبایل را وارد کنید.');
      setTrackedOrder(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        orderCode: cleanCode,
        phone: cleanPhone,
      });
      const res = await fetch(`/api/orders/track?${qs.toString()}`);
      const json = (await res.json().catch(() => ({}))) as {
        order?: PublicTrackedOrder;
        error?: string;
      };
      if (!res.ok || !json.order) {
        setTrackedOrder(null);
        setError(json.error || 'سفارشی با این مشخصات یافت نشد.');
        return;
      }
      setTrackedOrder(json.order);
    } catch {
      setTrackedOrder(null);
      setError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialOrderCode.trim() && initialPhone.trim()) {
      runTrackQuery(initialOrderCode, initialPhone);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runTrackQuery(orderCode, phone);
  };

  const fulfillmentStepIndex =
    trackedOrder?.status === 'shipped'
      ? 3
      : trackedOrder?.status === 'packing'
        ? 2
        : trackedOrder?.status === 'paid'
          ? 1
          : 0;

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-4">
        <div className="flex items-center gap-2.5">
          <Truck className="w-5 h-5 text-[var(--exo-accent)]" aria-hidden="true" />
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)]">
              پیگیری وضعیت سفارش
            </h1>
            <p className="text-xs text-[var(--exo-text-muted)]">
              مشاهده مرحله بسته‌بندی، ارسال و کد رهگیری مرسوله پستی با کد سفارش و شماره موبایل
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateAccount}
            className="text-xs sm:text-sm font-medium text-[var(--exo-text-body)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            حساب کاربری
          </button>
          <span aria-hidden="true" className="text-[var(--exo-border)]">|</span>
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--exo-accent-text)] hover:underline cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>بازگشت به فروشگاه</span>
          </button>
        </div>
      </div>

      {/* Lookup Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="track-order-code"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
            >
              کد سفارش
            </label>
            <input
              id="track-order-code"
              type="text"
              dir="ltr"
              required
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value)}
              placeholder="EXO-10001"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="track-order-phone"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
            >
              شماره موبایل ثبت‌شده در سفارش
            </label>
            <input
              id="track-order-phone"
              type="tel"
              dir="ltr"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="09123456789"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-4 py-3 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-6 py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{loading ? 'در حال استعلام...' : 'پیگیری سفارش'}</span>
          </button>
        </div>
      </form>

      {/* Tracking Result */}
      {trackedOrder && (
        <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--exo-divider)] pb-3 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums">
                {trackedOrder.order_code}
              </strong>
              <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
              <span className={`font-bold ${getStatusColorClass(trackedOrder.status)}`}>
                {getOrderStatusMeta(trackedOrder.status).label}
              </span>
            </div>
            <span className="text-xs text-[var(--exo-text-muted)] tabular-nums">
              {formatSyncTimestamp(trackedOrder.created_at)}
            </span>
          </div>

          {/* Fulfillment Progress Steps for paid/packing/shipped orders */}
          {fulfillmentStepIndex > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { step: 1, title: 'تایید و ثبت پرداخت', icon: CheckCircle2 },
                { step: 2, title: 'در حال بسته‌بندی', icon: PackageCheck },
                { step: 3, title: 'تحویل به پست / ارسال شده', icon: Truck },
              ].map((item) => {
                const Icon = item.icon;
                const active = fulfillmentStepIndex >= item.step;
                return (
                  <div
                    key={item.step}
                    className={`rounded-xl border px-3.5 py-3 flex items-center gap-2.5 text-xs font-semibold ${
                      active
                        ? 'border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)]'
                        : 'border-[var(--exo-border)] bg-[var(--exo-surface-2)] text-[var(--exo-text-muted)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.title}</span>
                  </div>
                );
              })}
            </div>
          )}

          {trackedOrder.shipping_tracking_code && (
            <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-semibold text-[var(--exo-accent-text)]">
                کد رهگیری مرسوله پستی / تیپاکس
              </span>
              <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums text-base">
                {trackedOrder.shipping_tracking_code}
              </strong>
            </div>
          )}

          <div className="rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--exo-text-muted)]">گیرنده و مقصد</span>
              <span className="font-semibold text-[var(--exo-text-primary)]">
                {trackedOrder.recipient_name} · {trackedOrder.province}، {trackedOrder.city}
              </span>
            </div>
            {trackedOrder.ref_id && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--exo-text-muted)]">کد رهگیری پرداخت</span>
                <span dir="ltr" className="font-semibold text-[var(--exo-text-primary)] tabular-nums">
                  {trackedOrder.ref_id}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[var(--exo-text-muted)]">هزینه ارسال</span>
              <span className="font-semibold text-[var(--exo-text-body)] tabular-nums">
                {trackedOrder.shipping_toman === 0
                  ? 'رایگان'
                  : `${formatTomanNumber(trackedOrder.shipping_toman)} تومان`}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--exo-divider)] pt-2 text-xs sm:text-sm font-extrabold">
              <span className="text-[var(--exo-text-primary)]">مبلغ کل سفارش</span>
              <span className="text-[var(--exo-accent-text)] tabular-nums">
                {formatTomanNumber(trackedOrder.total_toman)} تومان
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-bold text-[var(--exo-text-muted)] flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" aria-hidden="true" />
              <span>اقلام سفارش</span>
            </h2>
            <div className="divide-y divide-[var(--exo-divider)] rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4">
              {trackedOrder.items.map((item) => (
                <div
                  key={`${trackedOrder.order_code}-${item.productId}`}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span dir="auto" className="text-[var(--exo-text-primary)] font-medium truncate">
                    {item.name} ({toPersianDigits(item.quantity)} عدد)
                  </span>
                  <span className="font-bold text-[var(--exo-text-body)] tabular-nums shrink-0">
                    {formatTomanNumber(item.lineTotalToman)} تومان
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
