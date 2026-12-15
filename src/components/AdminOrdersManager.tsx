import {
  AlertCircle,
  Check,
  Loader2,
  MapPin,
  Package,
  PackageCheck,
  Phone,
  RefreshCw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatSyncTimestamp,
  formatTomanNumber,
  getOrderStatusMeta,
  toPersianDigits,
} from '../lib/format';
import type {
  AdminOrderFilter,
  AdminOrdersCounts,
  AdminOrdersResponse,
  OrderRecord,
  OrderStatus,
} from '../types/catalog';

interface AdminOrdersManagerProps {
  sessionToken: string;
  onUnauthorized: () => void;
}

const ORDER_FILTER_TABS: Array<{ id: AdminOrderFilter; label: string }> = [
  { id: 'all', label: 'همه' },
  { id: 'paid', label: 'پرداخت‌شده' },
  { id: 'packing', label: 'در حال بسته‌بندی' },
  { id: 'shipped', label: 'ارسال شده' },
  { id: 'pending_payment', label: 'در انتظار پرداخت' },
  { id: 'failed', label: 'ناموفق' },
  { id: 'cancelled', label: 'لغو شده' },
];

const DEFAULT_COUNTS: AdminOrdersCounts = {
  all: 0,
  paid: 0,
  packing: 0,
  shipped: 0,
  pending_payment: 0,
  failed: 0,
  cancelled: 0,
};

function getStatusTextClass(status: OrderStatus): string {
  const meta = getOrderStatusMeta(status);
  if (meta.tone === 'emerald') return 'text-[var(--exo-accent-text)]';
  if (meta.tone === 'amber') return 'text-[var(--exo-amber-text)]';
  if (meta.tone === 'rose') return 'text-[var(--exo-danger-text)]';
  return 'text-[var(--exo-text-muted)]';
}

export function AdminOrdersManager({
  sessionToken,
  onUnauthorized,
}: AdminOrdersManagerProps) {
  const [statusFilter, setStatusFilter] = useState<AdminOrderFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [counts, setCounts] = useState<AdminOrdersCounts>(DEFAULT_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [orderErrors, setOrderErrors] = useState<Record<string, string>>({});
  const [orderSuccess, setOrderSuccess] = useState<Record<string, string>>({});

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (debouncedQuery) qs.set('q', debouncedQuery);
      const queryStr = qs.toString();
      const url = queryStr ? `/api/admin/orders?${queryStr}` : '/api/admin/orders';

      const res = await fetch(url, {
        headers: { 'X-Admin-Session': sessionToken },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error('خطا در دریافت لیست سفارش‌ها.');
      }
      const data = (await res.json()) as AdminOrdersResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      setOrders(items);
      setCounts(data.counts ?? DEFAULT_COUNTS);

      setTrackingDrafts((prev) => {
        const next = { ...prev };
        for (const item of items) {
          if (next[item.id] === undefined) {
            next[item.id] = item.shipping_tracking_code || '';
          }
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, statusFilter, debouncedQuery, onUnauthorized]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const handleUpdateOrder = async (
    order: OrderRecord,
    nextStatus?: 'paid' | 'packing' | 'shipped' | 'cancelled'
  ) => {
    const draftTracking = (trackingDrafts[order.id] ?? order.shipping_tracking_code ?? '').trim();

    setUpdatingOrderId(order.id);
    setOrderErrors((prev) => {
      const copy = { ...prev };
      delete copy[order.id];
      return copy;
    });
    setOrderSuccess((prev) => {
      const copy = { ...prev };
      delete copy[order.id];
      return copy;
    });

    try {
      const payload: { status?: string; shipping_tracking_code: string } = {
        shipping_tracking_code: draftTracking,
      };
      if (nextStatus) {
        payload.status = nextStatus;
      }

      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        item?: OrderRecord;
        error?: string;
      };
      if (!res.ok || !json.item) {
        setOrderErrors((prev) => ({
          ...prev,
          [order.id]: json.error || 'خطا در بروزرسانی وضعیت سفارش.',
        }));
        return;
      }

      setTrackingDrafts((prev) => ({
        ...prev,
        [order.id]: json.item!.shipping_tracking_code || '',
      }));
      setOrderSuccess((prev) => ({
        ...prev,
        [order.id]: 'تغییرات سفارش ذخیره شد.',
      }));
      await fetchOrders();
    } catch {
      setOrderErrors((prev) => ({
        ...prev,
        [order.id]: 'خطا در برقراری ارتباط با سرور.',
      }));
    } finally {
      setUpdatingOrderId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter Tabs & Search Toolbar */}
      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-[var(--exo-text-primary)]">
              مدیریت سفارش‌های مشتریان
            </h2>
          </div>

          <button
            type="button"
            onClick={fetchOrders}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>بروزرسانی</span>
          </button>
        </div>

        {/* Status Filter Tabs */}
        <div
          role="tablist"
          aria-label="فیلتر وضعیت سفارش‌ها"
          className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)]"
        >
          {ORDER_FILTER_TABS.map((tab) => {
            const isSelected = statusFilter === tab.id;
            const countVal = counts[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--exo-surface)] text-[var(--exo-text-primary)] shadow-sm border border-[var(--exo-border)]'
                    : 'text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] opacity-80 tabular-nums">
                  ({toPersianDigits(countVal)})
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--exo-text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="جستجو بر اساس کد سفارش (EXO-...)، نام گیرنده، شماره موبایل یا کد رهگیری درگاه..."
            className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] pr-10 pl-9 py-2.5 text-xs sm:text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="پاک کردن جستجو"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      {/* Orders List */}
      {loading && orders.length === 0 ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-44 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] p-5 text-xs sm:text-sm text-[var(--exo-danger-text)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchOrders}
            className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-danger-border)] px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            تلاش مجدد
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--exo-text-primary)]">
            سفارشی مطابق فیلتر انتخابی یافت نشد.
          </p>
          <p className="text-xs text-[var(--exo-text-muted)]">
            فیلتر وضعیت یا عبارت جستجو را تغییر دهید.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const statusMeta = getOrderStatusMeta(order.status);
            const isUpdating = updatingOrderId === order.id;
            const trackingDraft = trackingDrafts[order.id] ?? order.shipping_tracking_code ?? '';

            return (
              <article
                key={order.id}
                className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4"
              >
                {/* Header Metadata Line (Zero-Pill) */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                    <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums">
                      {order.order_code}
                    </strong>
                    <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                    <span className={`font-bold ${getStatusTextClass(order.status)}`}>
                      {statusMeta.label}
                    </span>
                    <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                    <span className="text-xs text-[var(--exo-text-muted)]">
                      درگاه: {order.gateway_provider === 'zarinpal' ? 'زرین‌پال' : 'آزمایشی'}
                    </span>
                    {order.ref_id && (
                      <>
                        <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                        <span className="text-xs text-[var(--exo-text-body)] tabular-nums">
                          کد رهگیری درگاه: <strong dir="ltr">{order.ref_id}</strong>
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs text-[var(--exo-text-muted)] tabular-nums">
                    <span>{formatSyncTimestamp(order.created_at)}</span>
                  </div>
                </div>

                {/* Recipient & Shipping Info + Items Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-5 space-y-2.5 text-xs">
                    <div className="font-bold text-[var(--exo-text-primary)]">
                      مشخصات گیرنده و نشانی ارسال
                    </div>
                    <div className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-3.5 space-y-2 text-[var(--exo-text-body)] leading-relaxed">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--exo-text-primary)]">
                          {order.recipient_name}
                        </span>
                        <span dir="ltr" className="inline-flex items-center gap-1 tabular-nums font-medium">
                          <Phone className="w-3.5 h-3.5 text-[var(--exo-accent)]" aria-hidden="true" />
                          {order.recipient_phone}
                        </span>
                      </div>
                      <div dir="ltr" className="text-[11px] text-[var(--exo-text-muted)] text-right">
                        {order.customer_email}
                      </div>
                      <div className="flex items-start gap-1.5 pt-1 border-t border-[var(--exo-divider)]">
                        <MapPin className="w-3.5 h-3.5 text-[var(--exo-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          {order.province}، {order.city} — {order.address}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                        <span>کد پستی:</span>
                        <span dir="ltr" className="font-semibold text-[var(--exo-text-primary)]">
                          {order.postal_code}
                        </span>
                      </div>
                      {order.notes && (
                        <div className="pt-1.5 border-t border-[var(--exo-divider)] text-[11px] text-[var(--exo-text-muted)]">
                          یادداشت مشتری: {order.notes}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-7 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--exo-text-primary)]">
                        اقلام خریداری‌شده ({toPersianDigits(order.items.length)} ردیف)
                      </span>
                      <span className="text-[var(--exo-text-muted)] tabular-nums">
                        ارسال:{' '}
                        {order.shipping_toman === 0
                          ? 'رایگان'
                          : `${formatTomanNumber(order.shipping_toman)} تومان`}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] divide-y divide-[var(--exo-divider)] px-3.5">
                      {order.items.map((item) => (
                        <div
                          key={`${order.id}-${item.productId}`}
                          className="py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div dir="auto" className="font-semibold text-[var(--exo-text-primary)] truncate">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                              {toPersianDigits(item.quantity)} عدد ×{' '}
                              {formatTomanNumber(item.unitPriceToman)} تومان
                            </div>
                          </div>
                          <div className="font-bold text-[var(--exo-text-primary)] tabular-nums shrink-0">
                            {formatTomanNumber(item.lineTotalToman)} تومان
                          </div>
                        </div>
                      ))}
                      <div className="py-2.5 flex items-center justify-between text-xs sm:text-sm font-extrabold">
                        <span className="text-[var(--exo-text-primary)]">مبلغ کل سفارش</span>
                        <span className="text-[var(--exo-accent-text)] tabular-nums">
                          {formatTomanNumber(order.total_toman)} تومان
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Fulfillment & Tracking Code Controls */}
                <div className="border-t border-[var(--exo-divider)] pt-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5">
                      <label
                        htmlFor={`tracking-${order.id}`}
                        className="block text-[11px] font-semibold text-[var(--exo-text-body)] mb-1"
                      >
                        کد رهگیری مرسوله (پست / تیپاکس)
                      </label>
                      <input
                        id={`tracking-${order.id}`}
                        type="text"
                        dir="ltr"
                        value={trackingDraft}
                        onChange={(e) =>
                          setTrackingDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder="مثلاً: 19485000231456789012"
                        className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                      />
                    </div>

                    <div className="md:col-span-7 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleUpdateOrder(order, 'packing')}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                          order.status === 'packing'
                            ? 'border-[var(--exo-accent)] bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)]'
                            : 'border-[var(--exo-border)] bg-[var(--exo-surface-2)] text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)]'
                        }`}
                      >
                        <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>در حال بسته‌بندی</span>
                      </button>

                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleUpdateOrder(order, 'shipped')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--exo-accent)] hover:bg-[var(--exo-accent-hover)] px-3.5 py-2 text-xs font-bold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {isUpdating ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>ارسال شده</span>
                      </button>

                      {order.status !== 'paid' && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleUpdateOrder(order, 'paid')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <span>پرداخت‌شده</span>
                        </button>
                      )}

                      {order.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleUpdateOrder(order, 'cancelled')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs font-medium text-[var(--exo-text-muted)] hover:border-[var(--exo-danger-border)] hover:text-[var(--exo-danger-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <span>لغو سفارش</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {orderErrors[order.id] && (
                    <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{orderErrors[order.id]}</span>
                    </div>
                  )}

                  {orderSuccess[order.id] && (
                    <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-3.5 py-2 text-xs text-[var(--exo-accent-text)] flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{orderSuccess[order.id]}</span>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
