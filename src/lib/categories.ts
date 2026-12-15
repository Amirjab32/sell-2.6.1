import type { SiteSettings } from '../types/catalog';

export interface MegaMenuCategory {
  id: string;
  label: string;
  categoryFilter: string;
  subcategories: Array<{ label: string; query: string }>;
  brands: string[];
}

export const MEGA_MENU_CATEGORIES: MegaMenuCategory[] = [
  {
    id: 'laptops',
    label: 'لپ‌تاپ',
    categoryFilter: 'لپ‌تاپ',
    subcategories: [
      { label: 'لپ‌تاپ گیمینگ حرفه‌ای', query: 'گیمینگ' },
      { label: 'لپ‌تاپ مهندسی و رندرینگ', query: 'RTX' },
      { label: 'لپ‌تاپ‌های سری ROG و Legion', query: 'ROG' },
    ],
    brands: ['ASUS', 'MSI', 'Lenovo'],
  },
  {
    id: 'monitors',
    label: 'مانیتور',
    categoryFilter: 'مانیتور',
    subcategories: [
      { label: 'مانیتور گیمینگ ۲۴۰Hz و بالاتر', query: '240Hz' },
      { label: 'مانیتور OLED و QHD', query: 'OLED' },
      { label: 'مانیتور ۴K و طراحی دقیق', query: '4K' },
    ],
    brands: ['ASUS', 'LG', 'Samsung', 'MSI'],
  },
  {
    id: 'core-parts',
    label: 'قطعات اصلی کامپیوتر',
    categoryFilter: 'قطعات اصلی کامپیوتر',
    subcategories: [
      { label: 'کارت گرافیک RTX و Radeon', query: 'کارت گرافیک' },
      { label: 'پردازنده Intel و Ryzen', query: 'پردازنده' },
      { label: 'مادربرد و منبع تغذیه', query: 'مادربرد' },
    ],
    brands: ['ASUS', 'MSI', 'AMD', 'Intel', 'Corsair'],
  },
  {
    id: 'gaming-gear',
    label: 'تجهیزات گیمینگ',
    categoryFilter: 'تجهیزات گیمینگ',
    subcategories: [
      { label: 'کیبورد مکانیکال گیمینگ', query: 'کیبورد' },
      { label: 'ماوس وایرلس سبک‌وزن', query: 'ماوس' },
      { label: 'هدست استودیویی و گیمینگ', query: 'هدست' },
    ],
    brands: ['Logitech', 'Razer', 'SteelSeries'],
  },
  {
    id: 'accessories',
    label: 'لوازم جانبی',
    categoryFilter: 'لوازم جانبی',
    subcategories: [
      { label: 'ماوس‌پد کنترلی و سرعتی', query: 'ماوس‌پد' },
      { label: 'خنک‌کننده و خمیر حرارتی', query: 'خنک‌کننده' },
      { label: 'پایه مانیتور و هاب USB-C', query: 'پایه' },
    ],
    brands: ['Corsair', 'Logitech', 'Cooler Master'],
  },
  {
    id: 'storage-upgrade',
    label: 'حافظه و ارتقا',
    categoryFilter: 'حافظه و ارتقا',
    subcategories: [
      { label: 'حافظه SSD NVMe پرسرعت', query: 'SSD' },
      { label: 'رم DDR5 گیمینگ', query: 'DDR5' },
      { label: 'کیت‌های ارتقای سیستم', query: 'رم' },
    ],
    brands: ['Samsung', 'Corsair', 'Kingston', 'WD'],
  },
];

export const STORE_CONTACT = {
  brandName: 'اگزو تک',
  phoneDisplay: '۰۲۱-۸۸۹۴۱۲۰۰',
  phoneHref: 'tel:+982188941200',
  telegramHref: 'https://t.me/exotech_support',
  whatsappHref: 'https://wa.me/989120000000',
  hours: 'شنبه تا پنج‌شنبه، ۱۰:۰۰ تا ۱۹:۰۰',
  address: 'تهران، خیابان ولیعصر، مجتمع فناوری نور، واحد ۳۰۴',
  consultationNote:
    'برای دریافت مشاوره تخصصی انتخاب قطعه، استعلام قیمت لحظه‌ای و اسمبل سیستم، با کارشناسان ما در ارتباط باشید.',
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  featuredSection: {
    enabled: true,
    title: 'پیشنهادهای ویژه اگزو تک',
    subtitle: 'گلچین قطعات گیمینگ و سخت‌افزار منتخب با تضمین اصالت و گارانتی معتبر',
    limit: 4,
  },
  storeContact: {
    phone: STORE_CONTACT.phoneDisplay,
    workingHours: STORE_CONTACT.hours,
    address: STORE_CONTACT.address,
    telegramUrl: STORE_CONTACT.telegramHref,
    whatsappUrl: STORE_CONTACT.whatsappHref,
    consultationNote: STORE_CONTACT.consultationNote,
  },
  checkoutSettings: {
    shippingCostToman: 0,
    freeShippingThresholdToman: 0,
  },
};

export function toAsciiPhoneDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\d+]/g, '');
}

export function buildTelHref(phone: string): string {
  const digits = toAsciiPhoneDigits(phone);
  if (!digits) return STORE_CONTACT.phoneHref;
  if (digits.startsWith('+')) return `tel:${digits}`;
  if (digits.startsWith('0')) return `tel:+98${digits.slice(1)}`;
  return `tel:${digits}`;
}

export function buildMessengerShareUrl(baseUrl: string, text: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    parsed.searchParams.set('text', text);
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
