import {
  AlertCircle,
  ArrowRight,
  Check,
  Loader2,
  LogOut,
  Mail,
  Package,
  Save,
  Search,
  Truck,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatSyncTimestamp,
  formatTomanNumber,
  getOrderStatusMeta,
  toAsciiDigits,
  toPersianDigits,
} from '../lib/format';
import type { CustomerProfile, OrderRecord, OrderStatus } from '../types/catalog';

interface CustomerAccountPageProps {
  customer: CustomerProfile | null;
  customerSessionToken: string | null;
  customerAuthLoading: boolean;
  onAuthenticated: (token: string, customer: CustomerProfile) => void;
  onCustomerUpdated: (customer: CustomerProfile) => void;
  onLogout: () => void;
  onNavigateHome: () => void;
  onNavigateTrackOrder: (orderCode?: string, phone?: string) => void;
}

const IRAN_PROVINCES = [
  'تهران',
  'البرز',
  'اصفهان',
  'فارس',
  'خراسان رضوی',
  'آذربایجان شرقی',
  'مازندران',
  'گیلان',
  'قم',
  'خوزستان',
  'کرمان',
  'یزد',
  'مرکزی',
  'قزوین',
  'همدان',
  'آذربایجان غربی',
  'گلستان',
  'کرمانشاه',
  'هرمزگان',
  'بوشهر',
  'زنجان',
  'سمنان',
  'اردبیل',
  'لرستان',
  'سیستان و بلوچستان',
  'کردستان',
  'چهارمحال و بختیاری',
  'ایلام',
  'کهگیلویه و بویراحمد',
  'خراسان شمالی',
  'خراسان جنوبی',
];

function getStatusColorClass(status: OrderStatus): string {
  const meta = getOrderStatusMeta(status);
  if (meta.tone === 'emerald') return 'text-[var(--exo-accent-text)]';
  if (meta.tone === 'amber') return 'text-[var(--exo-amber-text)]';
  if (meta.tone === 'rose') return 'text-[var(--exo-danger-text)]';
  return 'text-[var(--exo-text-muted)]';
}

export function CustomerAccountPage({
  customer,
  customerSessionToken,
  customerAuthLoading,
  onAuthenticated,
  onCustomerUpdated,
  onLogout,
  onNavigateHome,
  onNavigateTrackOrder,
}: CustomerAccountPageProps) {
  // OTP auth state
  const [emailInput, setEmailInput] = useState('');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Editable profile state
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Orders history state
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) {
      setFullName('');
      setPhone('');
      setProvince('');
      setCity('');
      setPostalCode('');
      setAddress('');
      return;
    }
    setFullName(customer.full_name || '');
    setPhone(customer.phone || '');
    setProvince(customer.province || '');
    setCity(customer.city || '');
    setPostalCode(customer.postal_code || '');
    setAddress(customer.address || '');
  }, [customer]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const fetchMyOrders = useCallback(async () => {
    if (!customer) return;
    setOrdersLoading(true);
    setOrdersError(null);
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
      setOrdersError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setOrdersLoading(false);
    }
  }, [customer, customerSessionToken]);

  useEffect(() => {
    if (customer) {
      fetchMyOrders();
    } else {
      setOrders([]);
    }
  }, [customer, fetchMyOrders]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setAuthError(null);
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setAuthError('لطفاً یک نشانی ایمیل معتبر وارد کنید.');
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
      setResendCooldown(30);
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
    if (!/^\d{6}$/.test(cleanCode)) {
      setAuthError('کد تایید باید دقیقاً ۶ رقم باشد.');
      return;
    }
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
      setDevPreviewCode(null);
      setOtpCode('');
      onAuthenticated(json.sessionToken, json.customer);
    } catch {
      setAuthError('خطا در تایید کد.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    setProfileError(null);
    setProfileSuccess(null);

    const cleanPhone = toAsciiDigits(phone).replace(/[\s\-().]/g, '');
    const cleanPostal = toAsciiDigits(postalCode).replace(/[\s\-]/g, '');

    if (cleanPhone && !/^(\+?98|0)?9\d{9}$/.test(cleanPhone)) {
      setProfileError('شماره موبایل معتبر ایرانی (مانند 09123456789) وارد کنید.');
      return;
    }
    if (cleanPostal && !/^\d{10}$/.test(cleanPostal)) {
      setProfileError('کد پستی باید دقیقاً ۱۰ رقم بدون خط تیره باشد.');
      return;
    }

    setProfileSaving(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (customerSessionToken) {
        headers['X-Customer-Session'] = customerSessionToken;
      }

      const res = await fetch('/api/customer/profile', {
        method: 'PUT',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: cleanPhone,
          province: province.trim(),
          city: city.trim(),
          postal_code: cleanPostal,
          address: address.trim(),
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        customer?: CustomerProfile;
        error?: string;
      };
      if (!res.ok || !json.customer) {
        setProfileError(json.error || 'خطا در بروزرسانی اطلاعات پروفایل.');
        return;
      }

      onCustomerUpdated(json.customer);
      setProfileSuccess('اطلاعات پروفایل و نشانی شما با موفقیت ذخیره شد.');
    } catch {
      setProfileError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setProfileSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-4">
        <div className="flex items-center gap-2.5">
          <User className="w-5 h-5 text-[var(--exo-accent)]" aria-hidden="true" />
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)]">
              حساب کاربری و سوابق سفارش
            </h1>
            {customer && (
              <p dir="ltr" className="text-xs text-[var(--exo-text-muted)] text-right">
                {customer.email}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigateTrackOrder()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>پیگیری سفارش</span>
          </button>

          {customer && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs font-medium text-[var(--exo-text-muted)] hover:border-[var(--exo-danger-border)] hover:text-[var(--exo-danger-text)] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروج</span>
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
        <div className="h-52 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] animate-pulse" />
      ) : !customer ? (
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-8 max-w-md mx-auto space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[var(--exo-text-primary)]">
              ورود به حساب کاربری با کد ایمیل
            </h2>
            <p className="text-xs text-[var(--exo-text-muted)] leading-relaxed">
              برای مشاهده سفارش‌ها، کد رهگیری مرسوله و ویرایش نشانی ارسال، ایمیل خود را وارد کنید.
            </p>
          </div>

          {otpStep === 'email' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="account-auth-email"
                  className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                >
                  نشانی ایمیل
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--exo-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="account-auth-email"
                    type="email"
                    dir="ltr"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] pl-10 pr-4 py-2.5 text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>
              </div>

              {authError && (
                <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {authBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{authBusy ? 'در حال ارسال...' : 'ارسال کد تایید'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--exo-text-body)]">
                <span>
                  کد به <strong dir="ltr">{emailInput.trim().toLowerCase()}</strong> ارسال شد.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep('email');
                    setOtpCode('');
                    setDevPreviewCode(null);
                    setAuthError(null);
                  }}
                  className="font-semibold text-[var(--exo-accent-text)] hover:underline cursor-pointer"
                >
                  تغییر ایمیل
                </button>
              </div>

              {devPreviewCode && (
                <div className="rounded-xl bg-[var(--exo-accent-soft)] border border-[var(--exo-accent-border)] p-3 text-xs text-[var(--exo-accent-text)] flex items-center justify-between gap-2">
                  <span>
                    کد پیش‌نمایش:{' '}
                    <strong dir="ltr" className="tabular-nums text-sm">
                      {devPreviewCode}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtpCode(devPreviewCode)}
                    className="rounded-lg border border-[var(--exo-accent-border)] bg-[var(--exo-surface)] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                  >
                    جایگذاری
                  </button>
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
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-center text-lg font-bold tracking-[0.3em] text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />

              {authError && (
                <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={authBusy}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {authBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{authBusy ? 'در حال تایید...' : 'ورود به حساب'}</span>
                </button>
                <button
                  type="button"
                  disabled={authBusy || resendCooldown > 0}
                  onClick={() => handleRequestOtp()}
                  className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-xs font-medium text-[var(--exo-text-body)] disabled:opacity-50 tabular-nums cursor-pointer"
                >
                  {resendCooldown > 0
                    ? `${toPersianDigits(resendCooldown)} ثانیه`
                    : 'ارسال مجدد'}
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Right Column: Editable Customer Profile */}
          <section className="lg:col-span-5 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
              <h2 className="text-sm sm:text-base font-bold text-[var(--exo-text-primary)]">
                مشخصات و نشانی پیش‌فرض ارسال
              </h2>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div>
                <label
                  htmlFor="account-fullname"
                  className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                >
                  نام و نام خانوادگی
                </label>
                <input
                  id="account-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثلاً: علی رضایی"
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="account-phone"
                  className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                >
                  شماره موبایل
                </label>
                <input
                  id="account-phone"
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="09123456789"
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="account-province"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                  >
                    استان
                  </label>
                  <input
                    id="account-province"
                    type="text"
                    list="account-iran-provinces"
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    placeholder="تهران"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                  <datalist id="account-iran-provinces">
                    {IRAN_PROVINCES.map((prov) => (
                      <option key={prov} value={prov} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="account-city"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                  >
                    شهر
                  </label>
                  <input
                    id="account-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="تهران"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="account-postal"
                  className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                >
                  کد پستی ۱۰ رقمی
                </label>
                <input
                  id="account-postal"
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={10}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="1234567890"
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="account-address"
                  className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                >
                  نشانی کامل پستی
                </label>
                <textarea
                  id="account-address"
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="خیابان، کوچه، پلاک، طبقه و واحد..."
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] leading-6 focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </div>

              {profileError && (
                <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{profileError}</span>
                </div>
              )}

              {profileSuccess && (
                <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--exo-accent-text)] flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={profileSaving}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {profileSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{profileSaving ? 'در حال ذخیره...' : 'ذخیره اطلاعات پروفایل'}</span>
              </button>
            </form>
          </section>

          {/* Left Column: Customer Orders History */}
          <section className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm sm:text-base font-bold text-[var(--exo-text-primary)] flex items-center gap-2">
                <Package className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
                <span>سفارش‌های ثبت‌شده ({toPersianDigits(orders.length)})</span>
              </h2>
            </div>

            {ordersLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-36 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] animate-pulse"
                  />
                ))}
              </div>
            ) : ordersError ? (
              <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] p-4 text-xs sm:text-sm text-[var(--exo-danger-text)] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{ordersError}</span>
              </div>
            ) : orders.length === 0 ? (
              <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-8 text-center space-y-3">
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
                  return (
                    <article
                      key={order.id}
                      className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--exo-divider)] pb-3 text-xs sm:text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums">
                            {order.order_code}
                          </strong>
                          <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                          <span className={`font-bold ${getStatusColorClass(order.status)}`}>
                            {statusMeta.label}
                          </span>
                          {order.ref_id && (
                            <>
                              <span aria-hidden="true" className="text-[var(--exo-text-muted)]">·</span>
                              <span className="text-xs text-[var(--exo-text-muted)] tabular-nums">
                                رهگیری درگاه: <span dir="ltr">{order.ref_id}</span>
                              </span>
                            </>
                          )}
                        </div>
                        <span className="text-xs text-[var(--exo-text-muted)] tabular-nums">
                          {formatSyncTimestamp(order.created_at)}
                        </span>
                      </div>

                      {order.shipping_tracking_code && (
                        <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--exo-accent-text)]">
                            <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>کد رهگیری مرسوله پستی:</span>
                          </span>
                          <strong dir="ltr" className="text-[var(--exo-text-primary)] tabular-nums text-sm">
                            {order.shipping_tracking_code}
                          </strong>
                        </div>
                      )}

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

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--exo-divider)] pt-3 text-xs">
                        <div className="space-y-0.5 text-[var(--exo-text-muted)]">
                          <div>
                            ارسال به: {order.province}، {order.city} — {order.recipient_name}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateTrackOrder(order.order_code, order.recipient_phone)
                            }
                            className="text-[var(--exo-accent-text)] font-semibold hover:underline cursor-pointer"
                          >
                            مشاهده وضعیت دقیق بسته‌بندی و ارسال ←
                          </button>
                        </div>

                        <strong className="text-sm font-extrabold text-[var(--exo-accent-text)] tabular-nums">
                          جمع کل: {formatTomanNumber(order.total_toman)} تومان
                        </strong>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
