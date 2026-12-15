import {
  AlertCircle,
  Check,
  Loader2,
  Phone,
  Save,
  Sparkles,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_SITE_SETTINGS, isSafeHttpUrl } from '../lib/categories';
import { formatTomanNumber, toAsciiDigits, toPersianDigits } from '../lib/format';
import type { SiteSettings } from '../types/catalog';

interface AdminSiteSettingsProps {
  sessionToken: string;
  onUnauthorized: () => void;
  onSettingsUpdated?: (settings: SiteSettings) => void;
}

const FEATURED_LIMIT_OPTIONS = [4, 6, 8];

export function AdminSiteSettings({
  sessionToken,
  onUnauthorized,
  onSettingsUpdated,
}: AdminSiteSettingsProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Featured section state
  const [featuredEnabled, setFeaturedEnabled] = useState(
    DEFAULT_SITE_SETTINGS.featuredSection.enabled
  );
  const [featuredTitle, setFeaturedTitle] = useState(
    DEFAULT_SITE_SETTINGS.featuredSection.title
  );
  const [featuredSubtitle, setFeaturedSubtitle] = useState(
    DEFAULT_SITE_SETTINGS.featuredSection.subtitle
  );
  const [featuredLimit, setFeaturedLimit] = useState(
    DEFAULT_SITE_SETTINGS.featuredSection.limit
  );

  // Store contact state
  const [phone, setPhone] = useState(DEFAULT_SITE_SETTINGS.storeContact.phone);
  const [workingHours, setWorkingHours] = useState(
    DEFAULT_SITE_SETTINGS.storeContact.workingHours
  );
  const [address, setAddress] = useState(DEFAULT_SITE_SETTINGS.storeContact.address);
  const [telegramUrl, setTelegramUrl] = useState(
    DEFAULT_SITE_SETTINGS.storeContact.telegramUrl
  );
  const [whatsappUrl, setWhatsappUrl] = useState(
    DEFAULT_SITE_SETTINGS.storeContact.whatsappUrl
  );
  const [consultationNote, setConsultationNote] = useState(
    DEFAULT_SITE_SETTINGS.storeContact.consultationNote
  );

  // Checkout / shipping state
  const [shippingCostInput, setShippingCostInput] = useState(
    String(DEFAULT_SITE_SETTINGS.checkoutSettings.shippingCostToman)
  );
  const [freeShippingThresholdInput, setFreeShippingThresholdInput] = useState(
    String(DEFAULT_SITE_SETTINGS.checkoutSettings.freeShippingThresholdToman)
  );

  const hydrateForm = useCallback((settings: SiteSettings) => {
    setFeaturedEnabled(settings.featuredSection.enabled);
    setFeaturedTitle(settings.featuredSection.title);
    setFeaturedSubtitle(settings.featuredSection.subtitle);
    setFeaturedLimit(settings.featuredSection.limit);
    setPhone(settings.storeContact.phone);
    setWorkingHours(settings.storeContact.workingHours);
    setAddress(settings.storeContact.address);
    setTelegramUrl(settings.storeContact.telegramUrl);
    setWhatsappUrl(settings.storeContact.whatsappUrl);
    setConsultationNote(settings.storeContact.consultationNote);
    setShippingCostInput(String(settings.checkoutSettings?.shippingCostToman ?? 0));
    setFreeShippingThresholdInput(
      String(settings.checkoutSettings?.freeShippingThresholdToman ?? 0)
    );
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/admin/settings', {
        headers: { 'X-Admin-Session': sessionToken },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error('خطا در دریافت تنظیمات فروشگاه.');
      }
      const json = (await res.json()) as { settings?: SiteSettings };
      if (json.settings) {
        hydrateForm(json.settings);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'خطا در برقراری ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, onUnauthorized, hydrateForm]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (!featuredTitle.trim()) {
      setSaveError('عنوان باکس پیشنهادهای ویژه نمی‌تواند خالی باشد.');
      return;
    }
    if (!Number.isInteger(featuredLimit) || featuredLimit < 1 || featuredLimit > 12) {
      setSaveError('تعداد نمایش کالاهای ویژه باید عددی بین ۱ تا ۱۲ باشد.');
      return;
    }
    if (!phone.trim()) {
      setSaveError('شماره تماس فروشگاه نمی‌تواند خالی باشد.');
      return;
    }
    if (telegramUrl.trim() && !isSafeHttpUrl(telegramUrl)) {
      setSaveError('لینک تلگرام باید یک نشانی معتبر با https:// یا http:// باشد.');
      return;
    }
    if (whatsappUrl.trim() && !isSafeHttpUrl(whatsappUrl)) {
      setSaveError('لینک واتساپ یا ایتا باید یک نشانی معتبر با https:// یا http:// باشد.');
      return;
    }

    const parsedShippingCost = Number(toAsciiDigits(shippingCostInput).trim() || '0');
    const parsedThreshold = Number(toAsciiDigits(freeShippingThresholdInput).trim() || '0');
    if (!Number.isInteger(parsedShippingCost) || parsedShippingCost < 0) {
      setSaveError('هزینه ارسال باید عددی صحیح و غیرمنفی (به تومان) باشد.');
      return;
    }
    if (!Number.isInteger(parsedThreshold) || parsedThreshold < 0) {
      setSaveError('حداقل مبلغ ارسال رایگان باید عددی صحیح و غیرمنفی (به تومان) باشد.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({
          featuredSection: {
            enabled: featuredEnabled,
            title: featuredTitle.trim(),
            subtitle: featuredSubtitle.trim(),
            limit: featuredLimit,
          },
          storeContact: {
            phone: phone.trim(),
            workingHours: workingHours.trim(),
            address: address.trim(),
            telegramUrl: telegramUrl.trim(),
            whatsappUrl: whatsappUrl.trim(),
            consultationNote: consultationNote.trim(),
          },
          checkoutSettings: {
            shippingCostToman: parsedShippingCost,
            freeShippingThresholdToman: parsedThreshold,
          },
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const json = (await res.json()) as { settings?: SiteSettings; error?: string };
      if (!res.ok || !json.settings) {
        setSaveError(json.error || 'خطا در ذخیره تنظیمات.');
        return;
      }

      hydrateForm(json.settings);
      onSettingsUpdated?.(json.settings);
      setSaveSuccess('تنظیمات ویترین، اطلاعات تماس و هزینه ارسال با موفقیت ذخیره شد.');
    } catch {
      setSaveError('خطا در برقراری ارتباط با سرور هنگام ذخیره‌سازی.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-52 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] animate-pulse" />
        <div className="h-64 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] animate-pulse" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-2xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] p-5 text-xs sm:text-sm text-[var(--exo-danger-text)] flex items-center justify-between gap-4">
        <span>{loadError}</span>
        <button
          type="button"
          onClick={loadSettings}
          className="rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-danger-border)] px-4 py-2 text-xs font-semibold hover:opacity-90 cursor-pointer"
        >
          تلاش مجدد
        </button>
      </div>
    );
  }

  const limitChoices = FEATURED_LIMIT_OPTIONS.includes(featuredLimit)
    ? FEATURED_LIMIT_OPTIONS
    : [...FEATURED_LIMIT_OPTIONS, featuredLimit].sort((a, b) => a - b);

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Featured Showcase Settings */}
        <section className="lg:col-span-5 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
            <h2 className="text-sm font-bold text-[var(--exo-text-primary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              <span>تنظیمات باکس پیشنهادهای ویژه</span>
            </h2>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-3">
            <div>
              <div className="text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)]">
                نمایش باکس پیشنهادهای ویژه در صفحه اصلی
              </div>
              <div className="text-[11px] text-[var(--exo-text-muted)] mt-0.5">
                با غیرفعال کردن، این بخش در صفحه اول فروشگاه مخفی می‌شود
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={featuredEnabled}
              onClick={() => setFeaturedEnabled((prev) => !prev)}
              className={`h-6 w-11 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                featuredEnabled
                  ? 'bg-[var(--exo-accent)] justify-start'
                  : 'bg-[var(--exo-border)] justify-end'
              }`}
            >
              <span className="h-5 w-5 rounded-full bg-white shadow-sm" />
            </button>
          </div>

          <div>
            <label
              htmlFor="settings-featured-title"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
            >
              عنوان باکس ویژه
            </label>
            <input
              id="settings-featured-title"
              type="text"
              value={featuredTitle}
              onChange={(e) => setFeaturedTitle(e.target.value)}
              placeholder="پیشنهادهای ویژه اگزو تک"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="settings-featured-subtitle"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
            >
              زیرتیتر توضیحی
            </label>
            <textarea
              id="settings-featured-subtitle"
              rows={2}
              value={featuredSubtitle}
              onChange={(e) => setFeaturedSubtitle(e.target.value)}
              placeholder="گلچین قطعات گیمینگ و سخت‌افزار منتخب با تضمین اصالت و گارانتی معتبر"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--exo-text-body)] mb-2">
              تعداد کالاهای نمایش‌داده‌شده در باکس ویژه
            </span>
            <div className="grid grid-cols-3 gap-2">
              {limitChoices.map((countVal) => {
                const isSelected = featuredLimit === countVal;
                return (
                  <button
                    key={countVal}
                    type="button"
                    onClick={() => setFeaturedLimit(countVal)}
                    className={`rounded-xl border py-2 text-xs sm:text-sm font-bold tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[var(--exo-accent)] bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)]'
                        : 'border-[var(--exo-border)] bg-[var(--exo-surface-2)] text-[var(--exo-text-body)] hover:border-[var(--exo-accent)]'
                    }`}
                  >
                    {toPersianDigits(countVal)} کالا
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Store Contact & Consultation Settings */}
        <section className="lg:col-span-7 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
            <h2 className="text-sm font-bold text-[var(--exo-text-primary)] flex items-center gap-2">
              <Phone className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              <span>اطلاعات تماس و مشاوره فروشگاه</span>
            </h2>
            <span className="text-[11px] text-[var(--exo-text-muted)]">
              اعمال در نوار بالا، فوتر و پنجره‌های مشاوره و سفارش
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="settings-phone"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                شماره تماس نمایشی فروشگاه
              </label>
              <input
                id="settings-phone"
                type="text"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="۰۲۱-۸۸۹۴۱۲۰۰"
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="settings-hours"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                ساعات پاسخ‌گویی (نوار بالای سایت)
              </label>
              <input
                id="settings-hours"
                type="text"
                value={workingHours}
                onChange={(e) => setWorkingHours(e.target.value)}
                placeholder="شنبه تا پنج‌شنبه، ۱۰:۰۰ تا ۱۹:۰۰"
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-address"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
            >
              آدرس فروشگاه (فوتر و پنجره مشاوره)
            </label>
            <input
              id="settings-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="تهران، خیابان ولیعصر، مجتمع فناوری نور، واحد ۳۰۴"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="settings-telegram"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                لینک تلگرام (اختیاری)
              </label>
              <input
                id="settings-telegram"
                type="url"
                dir="ltr"
                value={telegramUrl}
                onChange={(e) => setTelegramUrl(e.target.value)}
                placeholder="https://t.me/..."
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="settings-whatsapp"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                لینک واتساپ یا ایتا (اختیاری)
              </label>
              <input
                id="settings-whatsapp"
                type="url"
                dir="ltr"
                value={whatsappUrl}
                onChange={(e) => setWhatsappUrl(e.target.value)}
                placeholder="https://wa.me/..."
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-note"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
            >
              متن راهنمای کوتاه پنجره مشاوره و ثبت سفارش
            </label>
            <textarea
              id="settings-note"
              rows={3}
              value={consultationNote}
              onChange={(e) => setConsultationNote(e.target.value)}
              placeholder="برای دریافت مشاوره تخصصی انتخاب قطعه، استعلام قیمت لحظه‌ای و اسمبل سیستم، با کارشناسان ما در ارتباط باشید."
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] leading-6 focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
          </div>
        </section>
      </div>

      {/* Checkout & Shipping Settings */}
      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--exo-divider)] pb-3">
          <h2 className="text-sm font-bold text-[var(--exo-text-primary)] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
            <span>تنظیمات ارسال و تسویه حساب</span>
          </h2>
          <span className="text-[11px] text-[var(--exo-text-muted)]">
            مقدار ۰ برای ارسال رایگان همیشگی
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="settings-shipping-cost"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
            >
              هزینه ارسال (تومان)
            </label>
            <input
              id="settings-shipping-cost"
              type="text"
              dir="ltr"
              inputMode="numeric"
              value={shippingCostInput}
              onChange={(e) => setShippingCostInput(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
            <div className="mt-1 text-[11px] text-[var(--exo-text-muted)] tabular-nums">
              {(() => {
                const n = Number(toAsciiDigits(shippingCostInput).trim() || '0');
                return Number.isFinite(n) && n > 0
                  ? `معادل: ${formatTomanNumber(n)} تومان`
                  : 'رایگان (۰ تومان)';
              })()}
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-free-shipping-threshold"
              className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
            >
              حداقل خرید برای ارسال رایگان (تومان)
            </label>
            <input
              id="settings-free-shipping-threshold"
              type="text"
              dir="ltr"
              inputMode="numeric"
              value={freeShippingThresholdInput}
              onChange={(e) => setFreeShippingThresholdInput(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] tabular-nums focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
            />
            <div className="mt-1 text-[11px] text-[var(--exo-text-muted)] tabular-nums">
              {(() => {
                const n = Number(toAsciiDigits(freeShippingThresholdInput).trim() || '0');
                return Number.isFinite(n) && n > 0
                  ? `ارسال رایگان برای سفارش‌های ${formatTomanNumber(n)} تومان به بالا`
                  : 'بدون آستانه ارسال رایگان';
              })()}
            </div>
          </div>
        </div>
      </section>

      {saveError && (
        <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-4 py-3 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{saveError}</span>
        </div>
      )}

      {saveSuccess && (
        <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-4 py-3 text-xs text-[var(--exo-accent-text)] flex items-center gap-2">
          <Check className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
          <span>{saveSuccess}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--exo-accent)] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات سایت'}</span>
        </button>
      </div>
    </form>
  );
}
