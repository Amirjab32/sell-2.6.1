import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { calculateShippingToman, formatTomanNumber, toAsciiDigits, toPersianDigits } from '../lib/format';
import { getCartSubtotalToman, getCartTotalCount } from '../lib/cart';
import type { CartItem, CheckoutSettings, CustomerProfile } from '../types/catalog';
import { ProductImage } from './ProductImage';

interface CheckoutPageProps {
  cartItems: CartItem[];
  checkoutSettings: CheckoutSettings;
  customer: CustomerProfile | null;
  customerSessionToken: string | null;
  customerAuthLoading: boolean;
  onAuthenticated: (token: string, customer: CustomerProfile) => void;
  onCustomerUpdated: (customer: CustomerProfile) => void;
  onLogout: () => void;
  onOpenCart: () => void;
  onNavigateHome: () => void;
  onNavigateOrders: () => void;
  onNavigatePath: (path: string) => void;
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

export function CheckoutPage({
  cartItems,
  checkoutSettings,
  customer,
  customerSessionToken,
  customerAuthLoading,
  onAuthenticated,
  onCustomerUpdated,
  onLogout,
  onOpenCart,
  onNavigateHome,
  onNavigateOrders,
  onNavigatePath,
}: CheckoutPageProps) {
  // Email OTP state
  const [emailInput, setEmailInput] = useState('');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Recipient form state (auto-filled from customer profile)
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) {
      setRecipientName('');
      setRecipientPhone('');
      setProvince('');
      setCity('');
      setPostalCode('');
      setAddress('');
      return;
    }
    setRecipientName((prev) => prev || customer.full_name || '');
    setRecipientPhone((prev) => prev || customer.phone || '');
    setProvince((prev) => prev || customer.province || '');
    setCity((prev) => prev || customer.city || '');
    setPostalCode((prev) => prev || customer.postal_code || '');
    setAddress((prev) => prev || customer.address || '');
  }, [customer]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const subtotalToman = getCartSubtotalToman(cartItems);
  const totalCount = getCartTotalCount(cartItems);
  const shippingToman =
    cartItems.length > 0 ? calculateShippingToman(subtotalToman, checkoutSettings) : 0;
  const totalPayableToman = subtotalToman + shippingToman;

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setAuthError(null);
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setAuthError('لطفاً یک نشانی ایمیل معتبر وارد کنید.');
      return;
    }

    setOtpSending(true);
    try {
      const res = await fetch('/api/customer/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        devCode?: string;
      };
      if (!res.ok) {
        setAuthError(json.error || 'ارسال کد تایید انجام نشد.');
        return;
      }
      setDevPreviewCode(json.devCode || null);
      setOtpStep('code');
      setResendCooldown(30);
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setOtpSending(false);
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

    setOtpVerifying(true);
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
        setAuthError(json.error || 'کد تایید معتبر نیست.');
        return;
      }
      setDevPreviewCode(null);
      setOtpCode('');
      onAuthenticated(json.sessionToken, json.customer);
    } catch {
      setAuthError('خطا در تایید کد ورود.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);

    if (!customer) {
      setCheckoutError('برای ثبت سفارش ابتدا باید با ایمیل وارد حساب کاربری شوید.');
      return;
    }
    if (cartItems.length === 0) {
      setCheckoutError('سبد خرید شما خالی است.');
      return;
    }

    const cleanPhone = toAsciiDigits(recipientPhone).replace(/[\s\-().]/g, '');
    const cleanPostal = toAsciiDigits(postalCode).replace(/[\s\-]/g, '');

    if (recipientName.trim().length < 2) {
      setCheckoutError('نام و نام خانوادگی گیرنده را وارد کنید.');
      return;
    }
    if (!/^(\+?98|0)?9\d{9}$/.test(cleanPhone)) {
      setCheckoutError('شماره موبایل معتبر ایرانی (مانند 09123456789) وارد کنید.');
      return;
    }
    if (province.trim().length < 2 || city.trim().length < 2) {
      setCheckoutError('نام استان و شهر را وارد کنید.');
      return;
    }
    if (!/^\d{10}$/.test(cleanPostal)) {
      setCheckoutError('کد پستی باید دقیقاً ۱۰ رقم بدون خط تیره باشد.');
      return;
    }
    if (address.trim().length < 8) {
      setCheckoutError('نشانی دقیق پستی (حداقل ۸ کاراکتر) را وارد کنید.');
      return;
    }

    setSubmittingOrder(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (customerSessionToken) {
        headers['X-Customer-Session'] = customerSessionToken;
      }

      const res = await fetch('/api/orders/checkout', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          items: cartItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          recipientName: recipientName.trim(),
          recipientPhone: cleanPhone,
          province: province.trim(),
          city: city.trim(),
          postalCode: cleanPostal,
          address: address.trim(),
          notes: notes.trim(),
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        paymentUrl?: string;
        error?: string;
      };

      if (!res.ok || !json.paymentUrl) {
        setCheckoutError(json.error || 'خطا در ثبت سفارش و اتصال به درگاه پرداخت.');
        return;
      }

      onCustomerUpdated({
        ...customer,
        full_name: recipientName.trim(),
        phone: cleanPhone.startsWith('9') ? `0${cleanPhone}` : cleanPhone,
        province: province.trim(),
        city: city.trim(),
        postal_code: cleanPostal,
        address: address.trim(),
      });

      if (json.paymentUrl.startsWith('/')) {
        onNavigatePath(json.paymentUrl);
      } else {
        window.location.assign(json.paymentUrl);
      }
    } catch {
      setCheckoutError('خطا در برقراری ارتباط با سرور تسویه حساب.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  if (cartItems.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-14">
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] text-[var(--exo-text-muted)]">
            <ShoppingCart className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)]">
            سبد خرید شما برای تسویه حساب خالی است
          </h1>
          <p className="text-xs sm:text-sm text-[var(--exo-text-muted)] max-w-md mx-auto leading-relaxed">
            برای ثبت سفارش آنلاین، ابتدا قطعات و تجهیزات مورد نیاز خود را از فروشگاه به سبد خرید اضافه کنید.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--exo-accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
              <span>بازگشت به فروشگاه</span>
            </button>
            {customer && (
              <button
                type="button"
                onClick={onNavigateOrders}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-5 py-2.5 text-sm font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
              >
                <Package className="w-4 h-4" aria-hidden="true" />
                <span>سفارش‌های من</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-4">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)]">
            تکمیل اطلاعات ارسال و پرداخت آنلاین
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--exo-text-muted)]">
            ثبت سفارش در اگزو تک تنها با ورود به حساب کاربری و تایید ایمیل انجام می‌شود.
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--exo-text-muted)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          <span>ادامه خرید</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Right Column (RTL): Customer Auth or Shipping Address Form */}
        <div className="lg:col-span-7 space-y-6">
          {customerAuthLoading ? (
            <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 space-y-4 animate-pulse">
              <div className="h-5 w-48 rounded bg-[var(--exo-surface-2)]" />
              <div className="h-11 w-full rounded-xl bg-[var(--exo-surface-2)]" />
              <div className="h-11 w-40 rounded-xl bg-[var(--exo-surface-2)]" />
            </div>
          ) : !customer ? (
            <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-5">
              <div className="flex items-start gap-3 border-b border-[var(--exo-divider)] pb-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--exo-accent-soft)] text-[var(--exo-accent)] shrink-0">
                  <Lock className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-[var(--exo-text-primary)]">
                    ورود یا ثبت‌نام سریع با کد ایمیل
                  </h2>
                  <p className="mt-1 text-xs text-[var(--exo-text-muted)] leading-relaxed">
                    برای پیگیری سفارش و حفظ سوابق خرید، ابتدا ایمیل خود را وارد کرده و کد یک‌بارمصرف را تایید کنید.
                  </p>
                </div>
              </div>

              {otpStep === 'email' ? (
                <form onSubmit={handleRequestOtp} className="space-y-4">
                  <div>
                    <label
                      htmlFor="checkout-auth-email"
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
                        id="checkout-auth-email"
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
                    <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-4 py-3 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{authError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={otpSending}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-6 py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {otpSending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{otpSending ? 'در حال ارسال کد...' : 'ارسال کد تایید'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--exo-text-body)]">
                    <span>
                      کد ۶ رقمی به <strong dir="ltr">{emailInput.trim().toLowerCase()}</strong> ارسال شد.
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
                    <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-4 py-3 text-xs text-[var(--exo-accent-text)] flex flex-wrap items-center justify-between gap-2">
                      <span>
                        حالت پیش‌نمایش توسعه (بدون سرویس ایمیل): کد تایید شما{' '}
                        <strong dir="ltr" className="tabular-nums text-sm">
                          {devPreviewCode}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setOtpCode(devPreviewCode)}
                        className="rounded-lg border border-[var(--exo-accent-border)] bg-[var(--exo-surface)] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                      >
                        جایگذاری خودکار
                      </button>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="checkout-auth-otp"
                      className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                    >
                      کد تایید ۶ رقمی
                    </label>
                    <input
                      id="checkout-auth-otp"
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-center text-lg font-bold tracking-[0.35em] text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>

                  {authError && (
                    <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-4 py-3 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{authError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={otpVerifying}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-6 py-2.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {otpVerifying && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                      <span>{otpVerifying ? 'در حال بررسی...' : 'تایید و ادامه خرید'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={otpSending || resendCooldown > 0}
                      onClick={() => handleRequestOtp()}
                      className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] disabled:opacity-50 transition-colors tabular-nums cursor-pointer"
                    >
                      {resendCooldown > 0
                        ? `ارسال مجدد (${toPersianDigits(resendCooldown)} ثانیه)`
                        : 'ارسال مجدد کد'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          ) : (
            <form
              id="checkout-shipping-form"
              onSubmit={handleCheckoutSubmit}
              className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-5"
            >
              {/* Logged-in customer bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-4">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                  <div className="text-xs sm:text-sm">
                    <span className="text-[var(--exo-text-muted)]">حساب کاربری تاییدشده: </span>
                    <strong dir="ltr" className="text-[var(--exo-text-primary)]">
                      {customer.email}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={onNavigateOrders}
                    className="font-semibold text-[var(--exo-accent-text)] hover:underline cursor-pointer"
                  >
                    سفارش‌های من
                  </button>
                  <span aria-hidden="true" className="text-[var(--exo-border)]">|</span>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center gap-1 text-[var(--exo-text-muted)] hover:text-[var(--exo-danger-text)] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>خروج</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[var(--exo-text-primary)]">
                  مشخصات گیرنده و نشانی تحویل
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="checkout-name"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    نام و نام خانوادگی گیرنده
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="مثلاً: علی رضایی"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="checkout-phone"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    شماره موبایل هماهنگی ارسال
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    dir="ltr"
                    required
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="09123456789"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="checkout-province"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    استان
                  </label>
                  <input
                    id="checkout-province"
                    type="text"
                    list="iran-provinces-list"
                    required
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    placeholder="تهران"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                  <datalist id="iran-provinces-list">
                    {IRAN_PROVINCES.map((prov) => (
                      <option key={prov} value={prov} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="checkout-city"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    شهر
                  </label>
                  <input
                    id="checkout-city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="تهران"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="checkout-postal"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    کد پستی ۱۰ رقمی (بدون خط تیره)
                  </label>
                  <input
                    id="checkout-postal"
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="1234567890"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="checkout-address"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    نشانی دقیق پستی
                  </label>
                  <textarea
                    id="checkout-address"
                    rows={3}
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="خیابان، کوچه، پلاک، طبقه و واحد..."
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] leading-6 focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="checkout-notes"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                  >
                    توضیحات تکمیلی سفارش (اختیاری)
                  </label>
                  <textarea
                    id="checkout-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="زمان مناسب تحویل یا هماهنگی خاص..."
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] leading-6 focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>
              </div>

              {checkoutError && (
                <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-4 py-3 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{checkoutError}</span>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Left Sticky Column (RTL): Order Invoice Summary & Pay CTA */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20">
          <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3.5">
              <h2 className="text-base font-bold text-[var(--exo-text-primary)]">
                خلاصه فاکتور سفارش
              </h2>
              <button
                type="button"
                onClick={onOpenCart}
                className="text-xs font-semibold text-[var(--exo-accent-text)] hover:underline cursor-pointer"
              >
                ویرایش سبد ({toPersianDigits(totalCount)} کالا)
              </button>
            </div>

            <div className="divide-y divide-[var(--exo-divider)] max-h-72 overflow-y-auto mini-scrollbar">
              {cartItems.map((item) => (
                <div key={item.productId} className="py-3 flex items-center gap-3">
                  <div className="h-12 w-12 shrink-0 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-image-bg)] p-1 flex items-center justify-center overflow-hidden">
                    <ProductImage
                      src={item.image_url}
                      alt={item.name}
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div dir="auto" className="text-xs font-semibold text-[var(--exo-text-primary)] truncate">
                      {item.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                      {toPersianDigits(item.quantity)} عدد · {formatTomanNumber(item.price_toman)} تومان
                    </div>
                  </div>
                  <div className="text-xs font-bold text-[var(--exo-text-primary)] tabular-nums whitespace-nowrap">
                    {formatTomanNumber(item.price_toman * item.quantity)} تومان
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--exo-divider)] pt-4 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between text-[var(--exo-text-body)]">
                <span>جمع کل کالاها</span>
                <span className="font-semibold tabular-nums">
                  {formatTomanNumber(subtotalToman)} تومان
                </span>
              </div>

              <div className="flex items-center justify-between text-[var(--exo-text-body)]">
                <span>هزینه ارسال</span>
                <span className="font-semibold tabular-nums text-[var(--exo-accent-text)]">
                  {shippingToman === 0
                    ? 'رایگان'
                    : `${formatTomanNumber(shippingToman)} تومان`}
                </span>
              </div>

              {checkoutSettings.shippingCostToman > 0 &&
                checkoutSettings.freeShippingThresholdToman > 0 && (
                  <div className="text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                    ارسال رایگان برای سفارش‌های بالای{' '}
                    {formatTomanNumber(checkoutSettings.freeShippingThresholdToman)} تومان
                  </div>
                )}

              <div className="flex items-center justify-between border-t border-[var(--exo-divider)] pt-3 text-sm sm:text-base font-extrabold text-[var(--exo-text-primary)]">
                <span>مبلغ قابل پرداخت</span>
                <span className="tabular-nums text-[var(--exo-accent-text)]">
                  {formatTomanNumber(totalPayableToman)} تومان
                </span>
              </div>
            </div>

            <button
              type="submit"
              form="checkout-shipping-form"
              disabled={!customer || submittingOrder}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-3.5 text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {submittingOrder ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CreditCard className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {submittingOrder
                  ? 'در حال انتقال به درگاه پرداخت...'
                  : 'پرداخت آنلاین و ثبت سفارش'}
              </span>
            </button>

            <div className="flex items-center gap-2 text-[11px] text-[var(--exo-text-muted)]">
              <ShieldCheck className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
              <span>قیمت و موجودی کالاها پیش از انتقال به درگاه به‌صورت لحظه‌ای از سرور تایید می‌شود.</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
