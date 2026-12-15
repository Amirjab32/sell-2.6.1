import { Check, Copy, MapPin, MessageCircle, Phone, Send, X } from 'lucide-react';
import { useState } from 'react';
import {
  buildMessengerShareUrl,
  buildTelHref,
  DEFAULT_SITE_SETTINGS,
  isSafeHttpUrl,
  toAsciiPhoneDigits,
} from '../lib/categories';
import { formatToman, getStockMeta } from '../lib/format';
import type { PublicProduct, StoreContactSettings } from '../types/catalog';

interface ConsultationModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeContact?: StoreContactSettings;
}

export function ConsultationModal({
  isOpen,
  onClose,
  storeContact = DEFAULT_SITE_SETTINGS.storeContact,
}: ConsultationModalProps) {
  const [copiedPhone, setCopiedPhone] = useState(false);

  if (!isOpen) return null;

  const hasTelegram = isSafeHttpUrl(storeContact.telegramUrl);
  const hasWhatsapp = isSafeHttpUrl(storeContact.whatsappUrl);
  const copyTarget = toAsciiPhoneDigits(storeContact.phone) || storeContact.phone;
  const noteText =
    storeContact.consultationNote.trim() || DEFAULT_SITE_SETTINGS.storeContact.consultationNote;

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(copyTarget);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 2000);
    } catch {
      setCopiedPhone(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consult-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto mini-scrollbar overscroll-contain rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-4">
          <h2 id="consult-modal-title" className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
            مشاوره خرید و تماس با کارشناسان
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره مشاوره"
            className="rounded-lg p-1.5 text-[var(--exo-text-muted)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <p className="text-xs sm:text-sm text-[var(--exo-text-body)] leading-relaxed">
            {noteText}
          </p>

          {storeContact.phone && (
            <div className="rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[var(--exo-text-muted)]">تلفن واحد فروش و مشاوره</div>
                <div className="mt-1 text-base sm:text-lg font-bold text-[var(--exo-text-primary)] tabular-nums" dir="ltr">
                  {storeContact.phone}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent-border)] hover:text-[var(--exo-text-primary)] transition-colors cursor-pointer"
                >
                  {copiedPhone ? (
                    <Check className="w-4 h-4 text-[var(--exo-accent)]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>{copiedPhone ? 'کپی شد' : 'کپی'}</span>
                </button>
                <a
                  href={buildTelHref(storeContact.phone)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--exo-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>تماس</span>
                </a>
              </div>
            </div>
          )}

          {(hasTelegram || hasWhatsapp) && (
            <div className={`grid gap-3 ${hasTelegram && hasWhatsapp ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {hasTelegram && (
                <a
                  href={storeContact.telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-2.5 text-sm font-medium text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
                >
                  <Send className="w-4 h-4 text-[var(--exo-accent)]" />
                  <span>تلگرام فروش</span>
                </a>
              )}
              {hasWhatsapp && (
                <a
                  href={storeContact.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-2.5 text-sm font-medium text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
                >
                  <MessageCircle className="w-4 h-4 text-[var(--exo-accent)]" />
                  <span>واتساپ فروش</span>
                </a>
              )}
            </div>
          )}

          {(storeContact.address || storeContact.workingHours) && (
            <div className="pt-3 text-xs text-[var(--exo-text-muted)] space-y-1.5 border-t border-[var(--exo-divider)]">
              {storeContact.address && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[var(--exo-text-muted)] shrink-0" />
                  <span>{storeContact.address}</span>
                </div>
              )}
              {storeContact.workingHours && (
                <div>ساعات پاسخ‌گویی: {storeContact.workingHours}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface OrderInquiryModalProps {
  product: PublicProduct | null;
  onClose: () => void;
  storeContact?: StoreContactSettings;
}

export function OrderInquiryModal({
  product,
  onClose,
  storeContact = DEFAULT_SITE_SETTINGS.storeContact,
}: OrderInquiryModalProps) {
  const [copiedSummary, setCopiedSummary] = useState(false);

  if (!product) return null;

  const stockMeta = getStockMeta(product.stock_status);
  const priceText = formatToman(product.price_toman);
  const productUrl = typeof window !== 'undefined' ? window.location.href : '';
  const inquiryMessage = `سلام، جهت استعلام موجودی و ثبت سفارش کالای زیر پیام می‌دهم:\n${product.name}\nقیمت نمایش‌داده‌شده: ${priceText}\nلینک: ${productUrl}`;

  const whatsappShareUrl = buildMessengerShareUrl(storeContact.whatsappUrl, inquiryMessage);
  const telegramShareUrl = buildMessengerShareUrl(storeContact.telegramUrl, inquiryMessage);

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(inquiryMessage);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setCopiedSummary(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-inquiry-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto mini-scrollbar overscroll-contain rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-4">
          <h2 id="order-inquiry-title" className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
            استعلام موجودی و ثبت سفارش
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره ثبت سفارش"
            className="rounded-lg p-1.5 text-[var(--exo-text-muted)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] p-4 space-y-2">
            <div className="text-xs text-[var(--exo-text-muted)]">
              {product.brand ? `${product.brand} · ` : ''}
              {product.category}
            </div>
            <div dir="auto" className="text-sm font-semibold text-[var(--exo-text-primary)] leading-relaxed">
              {product.name}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[var(--exo-divider)] text-sm">
              <span className="text-[var(--exo-text-muted)]">{stockMeta.label}</span>
              <span className="font-bold text-[var(--exo-accent-text)] tabular-nums">{priceText}</span>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-[var(--exo-text-body)] leading-relaxed">
            {storeContact.consultationNote.trim() ||
              'برای تایید نهایی موجودی انبار و ثبت سفارش، پیام آماده شامل نام کالا را از طریق پیام‌رسان ارسال کنید یا مستقیماً با واحد فروش تماس بگیرید.'}
          </p>

          {(whatsappShareUrl || telegramShareUrl) && (
            <div className="flex flex-col sm:flex-row gap-2.5">
              {whatsappShareUrl && (
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>ارسال پیام آماده در واتساپ</span>
                </a>
              )}
              {telegramShareUrl && (
                <a
                  href={telegramShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-3 text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
                >
                  <Send className="w-4 h-4 text-[var(--exo-accent)]" />
                  <span>پیام در تلگرام</span>
                </a>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--exo-divider)]">
            {storeContact.phone ? (
              <a
                href={buildTelHref(storeContact.phone)}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--exo-text-primary)] hover:text-[var(--exo-accent-text)] transition-colors tabular-nums"
              >
                <Phone className="w-4 h-4 text-[var(--exo-accent)]" />
                <span>تماس مستقیم: {storeContact.phone}</span>
              </a>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs font-medium text-[var(--exo-text-body)] hover:bg-[var(--exo-surface)] hover:border-[var(--exo-accent-border)] transition-colors cursor-pointer"
            >
              {copiedSummary ? (
                <Check className="w-4 h-4 text-[var(--exo-accent)]" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copiedSummary ? 'متن سفارش کپی شد' : 'کپی متن سفارش'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
