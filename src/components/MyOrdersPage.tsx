import { AlertCircle, ArrowRight, Loader2, LogOut, Mail, Package } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatSyncTimestamp,
  formatTomanNumber,
  getOrderStatusMeta,
  toAsciiDigits,
  toPersianDigits,
} from '../lib/format';
import type { CustomerProfile, OrderRecord } from '../types/catalog';

interface MyOrdersPageProps {
  customer: CustomerProfile | null;
  customerSessionToken: string | null;
  customerAuthLoading: boolean;
  onAuthenticated: (token: string, customer: CustomerProfile) => void;
  onLogout: () => void;
  onNavigateHome: () => void;
}

export function MyOrdersPage({
  customer,
  customerSessionToken,
  customerAuthLoading,
  onAuthenticated,
  onLogout,
  onNavigateHome,
}: MyOrdersPageProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline OTP login if not logged in
  const [emailInput, setEmailInput] = useState('');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const fetchMyOrders = useCallback(async () => {
    if (!customer) return;
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (customerSessionToken) {
        headers['X-Customer-Session'] = customerSessionToken;
      }
      const res = await fetch('/api/orders/my', {
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        throw new Error('خطا در دریافت لیست سفارش‌ها.');
      }
      const json = (await res.json()) as { orders?: OrderRecord[] };
      setOrders(Array.isArray(json.orders) ? json.orders : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [customer, customerSessionToken]);

  useEffect(() => {
    if (customer) {
      fetchMyOrders();
    } else {
      setOrders([]);
    }
  }, [customer, fetchMyOrders]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed) {
      setAuthError('ایمیل خود را وارد کنید.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/customer/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; devCode?: string };
      if (!res.ok) {
        setAuthError(json.error || 'ارسال کد انجام نشد.');
        return;
      }
      setDevPreviewCode(json.devCode || null);
      setOtpStep('code');
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanCode = toAsciiDigits(otpCode).replace(/\s+/g, '');
    setAuthBusy(true);
    try {
      const res = await fetch('/api/customer/auth/verify-otp', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput.trim().toLowerCase(), code: cleanCode }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        sessionToken?: string;
        customer?: CustomerProfile;
        error?: string;
      };
      if (!res.ok || !json.sessionToken || !json.customer) {
        setAuthError(json.error || 'کد تایید نامعتبر است.');
        return;
      }
      onAuthenticated(json.sessionToken, json.customer);
    } catch {
      setAuthError('خطا در تایید کد.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-4">
        <div className="flex items-center gap-2.5">
          <Package className="w-5 h-5 text-[var(--exo-accent)]" aria-hidden="true" />
          <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)]">
            سفارش‌های من
          </h1>
        </div>
        <div className="flex items-center gap-4">
          {customer && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--exo-text-muted)] hover:text-[var(--exo-danger-text)] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروج ({customer.email})</span>
            </button>
          )}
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

      {customerAuthLoading ? (
        <div className="h-44 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] animate-pulse" />
      ) : !customer ? (
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 max-w-md mx-auto space-y-4">
          <h2 className="text-base font-bold text-[var(--exo-text-primary)]">
            ورود برای مشاهده سوابق سفارش
          </h2>
          {otpStep === 'email' ? (
            <form onSubmit={handleRequestOtp} className="space-y-3">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--exo-text-muted)]" />
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] pl-10 pr-4 py-2.5 text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </div>
              {authError && <p className="text-xs text-[var(--exo-danger-text)]">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                {authBusy ? 'در حال ارسال...' : 'ارسال کد تایید'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              {devPreviewCode && (
                <div className="rounded-xl bg-[var(--exo-accent-soft)] border border-[var(--exo-accent-border)] p-3 text-xs text-[var(--exo-accent-text)]">
                  کد پیش‌نمایش: <strong dir="ltr">{devPreviewCode}</strong>
                </div>
              )}
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="123456"
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-center text-lg font-bold tracking-[0.3em] tabular-nums focus:border-[var(--exo-accent)] focus:outline-none"
              />
              {authError && <p className="text-xs text-[var(--exo-danger-text)]">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                {authBusy ? 'در حال تایید...' : 'ورود به حساب'}
              </button>
            </form>
          )}
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center py-12 text-sm text-[var(--exo-text-muted)] gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>در حال دریافت سفارش‌ها...</span>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] p-4 text-xs sm:text-sm text-[var(--exo-danger-text)] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-[var(--exo-text-primary)]">
            هنوز سفارشی در حساب شما ثبت نشده است.
          </p>
          <button
            type="button"
            onClick={onNavigateHome}
            className="rounded-xl bg-[var(--exo-accent)] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] cursor-pointer"
          >
            مشاهده محصولات فروشگاه
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const statusMeta = getOrderStatusMeta(order.status);
            const statusColor =
              statusMeta.tone === 'emerald'
                ? 'text-[var(--exo-accent-text)]'
                : statusMeta.tone === 'amber'
                  ? 'text-[var(--exo-amber-text)]'
                  : statusMeta.tone === 'rose'
                    ? 'text-[var(--exo-danger-text)]'
                    : 'text-[var(--exo-text-muted)]';

            return (
              <div
                key={order.id}
                className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--exo-divider)] pb-3 text-xs sm:text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums">
                      {order.order_code}
                    </strong>
                    <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                    <span className={`font-semibold ${statusColor}`}>{statusMeta.label}</span>
                    {order.ref_id && (
                      <>
                        <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                        <span className="text-xs text-[var(--exo-text-muted)] tabular-nums">
                          کد رهگیری: <span dir="ltr">{order.ref_id}</span>
                        </span>
                      </>
                    )}
                    {order.shipping_tracking_code && (
                      <>
                        <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                        <span className="text-xs font-semibold text-[var(--exo-accent-text)] tabular-nums">
                          کد مرسوله پستی: <span dir="ltr">{order.shipping_tracking_code}</span>
                        </span>
                      </>
                    )}
                  </div>
                  <span className="text-xs text-[var(--exo-text-muted)] tabular-nums">
                    {formatSyncTimestamp(order.created_at)}
                  </span>
                </div>

                <div className="divide-y divide-[var(--exo-divider)]">
                  {order.items.map((item) => (
                    <div
                      key={`${order.id}-${item.productId}`}
                      className="py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span dir="auto" className="text-[var(--exo-text-primary)] font-medium truncate">
                        {item.name} ({toPersianDigits(item.quantity)} عدد)
                      </span>
                      <span className="font-semibold text-[var(--exo-text-body)] tabular-nums shrink-0">
                        {formatTomanNumber(item.lineTotalToman)} تومان
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--exo-divider)] pt-3 text-xs">
                  <span className="text-[var(--exo-text-muted)]">
                    ارسال به: {order.province}، {order.city} — {order.recipient_name}
                  </span>
                  <strong className="text-sm font-extrabold text-[var(--exo-accent-text)] tabular-nums">
                    جمع کل: {formatTomanNumber(order.total_toman)} تومان
                  </strong>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
