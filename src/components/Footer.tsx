import { Clock, MapPin, Phone, Truck, User } from 'lucide-react';
import type { MouseEvent } from 'react';
import { DEFAULT_SITE_SETTINGS, MEGA_MENU_CATEGORIES, STORE_CONTACT } from '../lib/categories';
import { formatSyncTimestamp } from '../lib/format';
import type { StoreContactSettings } from '../types/catalog';

interface FooterProps {
  lastSyncedAt: string | null;
  onSelectCategory: (category: string) => void;
  onOpenConsultation: () => void;
  onNavigateAccount?: () => void;
  onNavigateTrackOrder?: () => void;
  onNavigatePath?: (path: string) => void;
  storeContact?: StoreContactSettings;
}

export function Footer({
  lastSyncedAt,
  onSelectCategory,
  onOpenConsultation,
  onNavigateAccount,
  onNavigateTrackOrder,
  onNavigatePath,
  storeContact = DEFAULT_SITE_SETTINGS.storeContact,
}: FooterProps) {
  const handleSpaLink = (event: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (
      onNavigatePath &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.button === 0
    ) {
      event.preventDefault();
      onNavigatePath(path);
    }
  };

  return (
    <footer className="mt-16 bg-[#111827] text-slate-300 border-t border-[#1F2937]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 text-lg font-extrabold text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#059669] text-white shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="6" y="6" width="12" height="12" rx="2" />
                <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 15h3M1 9h3M1 15h3" />
              </svg>
            </span>
            <span>{STORE_CONTACT.brandName}</span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-sm">
            فروشگاه تخصصی سخت‌افزار، لپ‌تاپ‌های گیمینگ و مهندسی، مانیتورهای حرفه‌ای و تجهیزات جانبی با گارانتی معتبر و قیمت‌های به‌روز.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white mb-3">دسته‌بندی‌های اصلی</h3>
          <ul className="grid grid-cols-2 gap-2 text-xs sm:text-sm">
            {MEGA_MENU_CATEGORIES.map((cat) => (
              <li key={cat.id}>
                <button
                  type="button"
                  onClick={() => onSelectCategory(cat.categoryFilter)}
                  className="text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer"
                >
                  {cat.label}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white mb-3">اطلاعات و راهنمای خرید</h3>
          <ul className="space-y-2.5 text-xs sm:text-sm">
            <li>
              <a
                href="/about"
                onClick={(e) => handleSpaLink(e, '/about')}
                className="text-slate-400 hover:text-emerald-400 transition-colors"
              >
                درباره اگزو تک
              </a>
            </li>
            <li>
              <a
                href="/warranty"
                onClick={(e) => handleSpaLink(e, '/warranty')}
                className="text-slate-400 hover:text-emerald-400 transition-colors"
              >
                شرایط گارانتی و ارسال
              </a>
            </li>
            <li>
              <a
                href="/contact"
                onClick={(e) => handleSpaLink(e, '/contact')}
                className="text-slate-400 hover:text-emerald-400 transition-colors"
              >
                تماس با ما
              </a>
            </li>
            <li>
              <a
                href="/track-order"
                onClick={(e) => {
                  if (onNavigatePath) {
                    handleSpaLink(e, '/track-order');
                  } else if (onNavigateTrackOrder) {
                    e.preventDefault();
                    onNavigateTrackOrder();
                  }
                }}
                className="text-slate-400 hover:text-emerald-400 transition-colors"
              >
                پیگیری وضعیت سفارش
              </a>
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-bold text-white">ارتباط و خدمات مشتریان</h3>
          <div className="space-y-2.5 text-xs sm:text-sm text-slate-400">
            {storeContact.phone && (
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={onOpenConsultation}
                  dir="ltr"
                  className="hover:text-emerald-400 transition-colors tabular-nums cursor-pointer"
                >
                  {storeContact.phone}
                </button>
              </div>
            )}
            {storeContact.address && (
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{storeContact.address}</span>
              </div>
            )}
            <div className="pt-1 flex flex-wrap items-center gap-4 text-xs">
              <a
                href="/track-order"
                onClick={(e) => {
                  if (onNavigatePath) {
                    handleSpaLink(e, '/track-order');
                  } else if (onNavigateTrackOrder) {
                    e.preventDefault();
                    onNavigateTrackOrder();
                  }
                }}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-emerald-400 transition-colors"
              >
                <Truck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>پیگیری سفارش</span>
              </a>
              {(onNavigatePath || onNavigateAccount) && (
                <a
                  href="/account"
                  onClick={(e) => {
                    if (onNavigatePath) {
                      handleSpaLink(e, '/account');
                    } else if (onNavigateAccount) {
                      e.preventDefault();
                      onNavigateAccount();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-slate-300 hover:text-emerald-400 transition-colors"
                >
                  <User className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>حساب کاربری و سوابق</span>
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-[#1F2937] bg-[#0B0F17]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>آخرین همگام‌سازی قیمت‌ها:</span>
            <span className="text-slate-200 font-medium tabular-nums">
              {formatSyncTimestamp(lastSyncedAt)}
            </span>
          </div>
          <div>تمامی حقوق برای فروشگاه تخصصی {STORE_CONTACT.brandName} محفوظ است.</div>
        </div>
      </div>
    </footer>
  );
}
