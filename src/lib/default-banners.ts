import type { PublicBanner } from '../types/catalog';

export const DEFAULT_HERO_BANNERS: PublicBanner[] = [
  {
    id: 'banner-seed-gpu',
    title: 'کارت‌های گرافیک و قطعات اصلی کامپیوتر',
    image_url: '/images/banner-gpu.svg',
    target_type: 'category',
    target_value: 'قطعات اصلی کامپیوتر',
    sort_order: 0,
  },
  {
    id: 'banner-seed-laptop',
    title: 'لپ‌تاپ‌های گیمینگ و مهندسی',
    image_url: '/images/banner-laptop.svg',
    target_type: 'category',
    target_value: 'لپ‌تاپ',
    sort_order: 1,
  },
  {
    id: 'banner-seed-monitor',
    title: 'مانیتورهای OLED و گیمینگ',
    image_url: '/images/banner-monitor.svg',
    target_type: 'category',
    target_value: 'مانیتور',
    sort_order: 2,
  },
];
