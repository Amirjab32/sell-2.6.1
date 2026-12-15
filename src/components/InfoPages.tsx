import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Headphones,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Send,
  ShieldCheck,
  Truck,
  Wrench,
} from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import {
  buildTelHref,
  DEFAULT_SITE_SETTINGS,
  isSafeHttpUrl,
  STORE_CONTACT,
  toAsciiPhoneDigits,
} from '../lib/categories';
import { formatTomanNumber } from '../lib/format';
import type { CheckoutSettings, StoreContactSettings } from '../types/catalog';

function handleSpaNavigation(
  event: MouseEvent<HTMLAnchorElement>,
  targetPath: string,
  onNavigatePath: (path: string) => void
) {
  if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
    event.preventDefault();
    onNavigatePath(targetPath);
  }
}

interface InfoBreadcrumbProps {
  currentLabel: string;
  onNavigatePath: (path: string) => void;
}

function InfoBreadcrumb({ currentLabel, onNavigatePath }: InfoBreadcrumbProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exo-divider)] pb-4">
      <nav aria-label="مسیر صفحه" className="flex items-center gap-2 text-xs sm:text-sm text-[var(--exo-text-muted)]">
        <a
          href="/"
          onClick={(e) => handleSpaNavigation(e, '/', onNavigatePath)}
          className="hover:text-[var(--exo-accent-text)] transition-colors"
        >
          فروشگاه اگزو تک
        </a>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-[var(--exo-text-primary)]">{currentLabel}</span>
      </nav>

      <a
        href="/"
        onClick={(e) => handleSpaNavigation(e, '/', onNavigatePath)}
        className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--exo-accent-text)] hover:underline"
      >
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
        <span>بازگشت به ویترین فروشگاه</span>
      </a>
    </div>
  );
}

interface AboutPageProps {
  onNavigatePath: (path: string) => void;
  onOpenConsultation: () => void;
}

export function AboutPage({ onNavigatePath, onOpenConsultation }: AboutPageProps) {
  const pillars = [
    {
      icon: ShieldCheck,
      title: 'اصالت و پلمپ معتبر',
      description:
        'تمامی قطعات سخت‌افزاری، کارت‌های گرافیک، لپ‌تاپ‌ها و تجهیزات جانبی با تضمین اصالت فیزیکی، پلمپ کارخانه‌ای و گارانتی شرکتی معتبر عرضه می‌شوند.',
    },
    {
      icon: Cpu,
      title: 'قیمت‌گذاری شفاف و به‌روز',
      description:
        'لیست قیمت محصولات به‌صورت پیوسته با نرخ روز بازار سخت‌افزار همگام‌سازی می‌شود تا پیش از خرید، تصویر دقیق و بدون ابهامی از هزینه نهایی داشته باشید.',
    },
    {
      icon: Wrench,
      title: 'مشاوره تخصصی اسمبل و سازگاری',
      description:
        'تیم فنی اگزو تک پیش از ثبت سفارش، سازگاری قطعاتی مانند پردازنده، مادربرد، رم، منبع تغذیه و فضای کیس را برای کاربری گیمینگ یا رندرینگ بررسی می‌کند.',
    },
    {
      icon: Truck,
      title: 'بسته‌بندی ایمن و رهگیری شفاف',
      description:
        'سفارش‌ها با بسته‌بندی ضربه‌گیر استاندارد ارسال می‌شوند و پس از تحویل به پست یا تیپاکس، کد رهگیری مرسوله مستقیماً در صفحه پیگیری سفارش قابل مشاهده است.',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <InfoBreadcrumb currentLabel="درباره اگزو تک" onNavigatePath={onNavigatePath} />

      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-8 space-y-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--exo-accent-soft)] border border-[var(--exo-accent-border)] text-[var(--exo-accent-text)] shrink-0">
            <Award className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--exo-text-primary)] tracking-tight">
              درباره {STORE_CONTACT.brandName}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--exo-text-muted)] mt-0.5">
              مرجع تخصصی فروش سخت‌افزار کامپیوتر، لپ‌تاپ گیمینگ و تجهیزات حرفه‌ای
            </p>
          </div>
        </div>

        <p className="text-sm sm:text-base text-[var(--exo-text-body)] leading-relaxed max-w-3xl">
          فروشگاه تخصصی اگزو تک با تمرکز بر تامین مستقیم سخت‌افزار حرفه‌ای، لپ‌تاپ‌های گیمینگ و مهندسی،
          مانیتورهای نرخ نوسازی بالا و تجهیزات جانبی گیمینگ شکل گرفته است. هدف ما فراهم کردن یک تجربه خرید
          شفاف، مطمئن و متکی بر دانش فنی است تا کاربران خانگی، گیمرها و استودیوهای تولید محتوا بتوانند
          قطعات مورد نیاز خود را با اطمینان از اصالت و قیمت واقعی تهیه کنند.
        </p>
      </section>

      <section aria-label="ارزش‌ها و استانداردهای اگزو تک" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {pillars.map((item) => {
          const Icon = item.icon;
          return (
            <article
              key={item.title}
              className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-2.5 transition-colors duration-150 hover:border-[var(--exo-accent-border)]"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] text-[var(--exo-accent)] shrink-0">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <h2 className="text-base font-bold text-[var(--exo-text-primary)]">{item.title}</h2>
              </div>
              <p className="text-xs sm:text-sm text-[var(--exo-text-body)] leading-relaxed">
                {item.description}
              </p>
            </article>
          );
        })}
      </section>

      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
            پیش از خرید نیاز به راهنمایی فنی دارید؟
          </h2>
          <p className="text-xs sm:text-sm text-[var(--exo-text-muted)]">
            می‌توانید شرایط گارانتی را بررسی کنید یا مستقیماً با کارشناسان فروش اگزو تک گفتگو کنید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href="/warranty"
            onClick={(e) => handleSpaNavigation(e, '/warranty', onNavigatePath)}
            className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors whitespace-nowrap"
          >
            شرایط گارانتی و ارسال
          </a>
          <a
            href="/contact"
            onClick={(e) => handleSpaNavigation(e, '/contact', onNavigatePath)}
            className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors whitespace-nowrap"
          >
            تماس با ما
          </a>
          <button
            type="button"
            onClick={onOpenConsultation}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--exo-accent)] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Headphones className="w-4 h-4" aria-hidden="true" />
            <span>مشاوره خرید</span>
          </button>
        </div>
      </section>
    </div>
  );
}

interface ContactPageProps {
  storeContact?: StoreContactSettings;
  onNavigatePath: (path: string) => void;
  onOpenConsultation: () => void;
}

export function ContactPage({
  storeContact = DEFAULT_SITE_SETTINGS.storeContact,
  onNavigatePath,
  onOpenConsultation,
}: ContactPageProps) {
  const [copiedPhone, setCopiedPhone] = useState(false);

  const phone = storeContact.phone.trim() || DEFAULT_SITE_SETTINGS.storeContact.phone;
  const workingHours =
    storeContact.workingHours.trim() || DEFAULT_SITE_SETTINGS.storeContact.workingHours;
  const address = storeContact.address.trim() || DEFAULT_SITE_SETTINGS.storeContact.address;
  const consultationNote =
    storeContact.consultationNote.trim() || DEFAULT_SITE_SETTINGS.storeContact.consultationNote;
  const hasWhatsapp = isSafeHttpUrl(storeContact.whatsappUrl);
  const hasTelegram = isSafeHttpUrl(storeContact.telegramUrl);
  const copyTarget = toAsciiPhoneDigits(phone) || phone;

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
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <InfoBreadcrumb currentLabel="تماس با ما" onNavigatePath={onNavigatePath} />

      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--exo-accent-soft)] border border-[var(--exo-accent-border)] text-[var(--exo-accent-text)] shrink-0">
            <Phone className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--exo-text-primary)] tracking-tight">
              تماس با {STORE_CONTACT.brandName}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--exo-text-muted)] mt-0.5">
              ارتباط مستقیم با واحد فروش، مشاوره سخت‌افزار و پشتیبانی سفارش‌ها
            </p>
          </div>
        </div>
        <p className="text-sm text-[var(--exo-text-body)] leading-relaxed max-w-3xl">
          {consultationNote}
        </p>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-sm font-bold text-[var(--exo-text-primary)]">
            <Phone className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
            <span>تلفن تماس فروشگاه</span>
          </div>
          <div dir="ltr" className="text-lg font-extrabold text-[var(--exo-text-primary)] tabular-nums text-right">
            {phone}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={buildTelHref(phone)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--exo-accent)] px-3.5 py-2 text-xs font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors"
            >
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>برقراری تماس</span>
            </a>
            <button
              type="button"
              onClick={handleCopyPhone}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:border-[var(--exo-accent-border)] transition-colors cursor-pointer"
            >
              {copiedPhone ? (
                <Check className="w-3.5 h-3.5 text-[var(--exo-accent)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedPhone ? 'کپی شد' : 'کپی شماره'}</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-sm font-bold text-[var(--exo-text-primary)]">
            <Clock className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
            <span>ساعات پاسخ‌گویی</span>
          </div>
          <p className="text-sm text-[var(--exo-text-body)] leading-relaxed tabular-nums">
            {workingHours}
          </p>
          <p className="text-xs text-[var(--exo-text-muted)]">
            ثبت سفارش اینترنتی به‌صورت شبانه‌روزی در سایت فعال است و پردازش مرسوله‌ها در ساعات کاری انجام می‌شود.
          </p>
        </div>

        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-sm font-bold text-[var(--exo-text-primary)]">
            <MapPin className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
            <span>نشانی فروشگاه</span>
          </div>
          <p className="text-sm text-[var(--exo-text-body)] leading-relaxed">{address}</p>
        </div>
      </section>

      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-7 space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
          گفتگوی آنلاین در پیام‌رسان‌ها و پیگیری سفارش
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {hasWhatsapp && (
            <a
              href={storeContact.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--exo-accent)] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              <span>پیام در واتساپ</span>
            </a>
          )}
          {hasTelegram && (
            <a
              href={storeContact.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
            >
              <Send className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              <span>ارتباط در تلگرام</span>
            </a>
          )}
          <button
            type="button"
            onClick={onOpenConsultation}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            <Headphones className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
            <span>پنجره مشاوره سریع</span>
          </button>
          <a
            href="/track-order"
            onClick={(e) => handleSpaNavigation(e, '/track-order', onNavigatePath)}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
          >
            <Truck className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
            <span>پیگیری وضعیت سفارش</span>
          </a>
        </div>
      </section>
    </div>
  );
}

interface WarrantyPageProps {
  checkoutSettings?: CheckoutSettings;
  onNavigatePath: (path: string) => void;
  onOpenConsultation: () => void;
}

export function WarrantyPage({
  checkoutSettings,
  onNavigatePath,
  onOpenConsultation,
}: WarrantyPageProps) {
  const shippingCost = checkoutSettings?.shippingCostToman ?? 0;
  const freeThreshold = checkoutSettings?.freeShippingThresholdToman ?? 0;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <InfoBreadcrumb currentLabel="شرایط گارانتی، اصالت کالا و ارسال" onNavigatePath={onNavigatePath} />

      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--exo-accent-soft)] border border-[var(--exo-accent-border)] text-[var(--exo-accent-text)] shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--exo-text-primary)] tracking-tight">
              شرایط گارانتی، تضمین اصالت کالا و نحوه ارسال
            </h1>
            <p className="text-xs sm:text-sm text-[var(--exo-text-muted)] mt-0.5">
              تعهد اگزو تک به تحویل کالای آکبند، پوشش گارانتی معتبر و ارسال ایمن به سراسر کشور
            </p>
          </div>
        </div>
      </section>

      <div className="space-y-5">
        <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 space-y-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
              ۱. تضمین اصالت و پلمپ بودن کالا
            </h2>
          </div>
          <ul className="space-y-2 text-xs sm:text-sm text-[var(--exo-text-body)] leading-relaxed list-disc pr-5">
            <li>
              تمامی قطعات اصلی کامپیوتر، لپ‌تاپ‌ها و تجهیزات گیمینگ با ضمانت اصالت کالا و تطابق کامل شماره سریال
              کالا با کارت گارانتی عرضه می‌شوند.
            </li>
            <li>
              اقلام نو به‌صورت آکبند و با پلمپ معتبر شرکت واردکننده یا سازنده تحویل مشتری می‌گردند.
            </li>
            <li>
              در صورت نیاز به اسمبل و تست پیش از ارسال، نصب قطعات تنها با درخواست و تایید قبلی خریدار انجام
              خواهد شد و جعبه‌ها و متعلقات کامل همراه سیستم ارسال می‌شوند.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 space-y-3">
          <div className="flex items-center gap-2.5">
            <PackageCheck className="w-5 h-5 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
              ۲. شرایط گارانتی و مهلت ۷ روزه بررسی سلامت فنی
            </h2>
          </div>
          <ul className="space-y-2 text-xs sm:text-sm text-[var(--exo-text-body)] leading-relaxed list-disc pr-5">
            <li>
              مدت و نام شرکت گارانتی‌کننده هر کالا در صفحه اختصاصی محصول درج شده است و خدمات پس از فروش
              مطابق ضوابط شرکت گارانتی‌کننده ارائه می‌شود.
            </li>
            <li>
              برای ایرادات ذاتی و کارخانه‌ای، ۷ روز مهلت بررسی و اعلام مشکل پس از تحویل در نظر گرفته شده است؛
              نگهداری جعبه، لوازم جانبی کامل و سالم ماندن برچسب‌های سریال الزامی است.
            </li>
            <li>
              آسیب‌های فیزیکی (شکستگی، ضربه، سوختگی ناشی از نوسان برق یا استفاده از پاور غیراستاندارد)، تماس با
              مایعات و دستکاری یا تعمیر در مراکز غیرمجاز مشمول گارانتی نخواهد بود.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-6 space-y-3">
          <div className="flex items-center gap-2.5">
            <Truck className="w-5 h-5 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-bold text-[var(--exo-text-primary)]">
              ۳. بسته‌بندی تخصصی و نحوه ارسال سفارش‌ها
            </h2>
          </div>
          <ul className="space-y-2 text-xs sm:text-sm text-[var(--exo-text-body)] leading-relaxed list-disc pr-5">
            <li>
              سفارش‌های تاییدشده با بسته‌بندی چندلایه ضدضربه برای حفاظت از قطعات حساس (مانند کارت گرافیک،
              مادربرد و مانیتور) آماده و ارسال می‌شوند.
            </li>
            <li>
              ارسال در شهر تهران از طریق پیک اختصاصی و برای سایر شهرها از طریق پست پیشتاز یا تیپاکس انجام
              می‌شود و کد رهگیری مرسوله در بخش پیگیری سفارش ثبت می‌گردد.
            </li>
            <li>
              {shippingCost <= 0
                ? 'در حال حاضر ارسال تمامی سفارش‌ها با تعرفه رایگان در صفحه تسویه حساب محاسبه می‌شود.'
                : freeThreshold > 0
                  ? `تعرفه ارسال پایه ${formatTomanNumber(shippingCost)} تومان است و برای سفارش‌های بالای ${formatTomanNumber(freeThreshold)} تومان ارسال به‌صورت رایگان محاسبه می‌شود.`
                  : `هزینه ارسال استاندارد ${formatTomanNumber(shippingCost)} تومان است و پیش از پرداخت به‌صورت شفاف در پیش‌فاکتور نمایش داده می‌شود.`}
            </li>
          </ul>
        </section>
      </div>

      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs sm:text-sm text-[var(--exo-text-body)]">
          سوالی درباره گارانتی یک قطعه خاص یا وضعیت ارسال بسته خود دارید؟
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="/track-order"
            onClick={(e) => handleSpaNavigation(e, '/track-order', onNavigatePath)}
            className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
          >
            پیگیری سفارش
          </a>
          <a
            href="/contact"
            onClick={(e) => handleSpaNavigation(e, '/contact', onNavigatePath)}
            className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--exo-text-primary)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors"
          >
            تماس با ما
          </a>
          <button
            type="button"
            onClick={onOpenConsultation}
            className="rounded-xl bg-[var(--exo-accent)] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
          >
            مشاوره با کارشناس
          </button>
        </div>
      </section>
    </div>
  );
}
