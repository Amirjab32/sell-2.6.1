import { DEFAULT_SITE_SETTINGS, isSafeHttpUrl } from '../src/lib/categories';
import type {
  CheckoutSettings,
  FeaturedSectionSettings,
  SiteSettings,
  StoreContactSettings,
} from '../src/types/catalog';
import type { D1DatabaseLike } from './db-types';
import { ensureSiteSettingsSchema } from './schema-compat';

const META_KEY_FEATURED = 'featured_section';
const META_KEY_CONTACT = 'store_contact';
const META_KEY_CHECKOUT = 'checkout_settings';

function sanitizeFeaturedSection(raw: unknown): FeaturedSectionSettings {
  const defaults = DEFAULT_SITE_SETTINGS.featuredSection;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...defaults };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 120)
      : defaults.title;
  const subtitle =
    typeof obj.subtitle === 'string' ? obj.subtitle.trim().slice(0, 240) : defaults.subtitle;
  const limitNum = Number(obj.limit);
  const limit =
    Number.isFinite(limitNum) && limitNum >= 1 && limitNum <= 12
      ? Math.floor(limitNum)
      : defaults.limit;

  return { enabled, title, subtitle, limit };
}

function sanitizeStoreContact(raw: unknown): StoreContactSettings {
  const defaults = DEFAULT_SITE_SETTINGS.storeContact;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...defaults };
  }
  const obj = raw as Record<string, unknown>;
  const phone = typeof obj.phone === 'string' ? obj.phone.trim().slice(0, 60) : defaults.phone;
  const workingHours =
    typeof obj.workingHours === 'string'
      ? obj.workingHours.trim().slice(0, 120)
      : defaults.workingHours;
  const address =
    typeof obj.address === 'string' ? obj.address.trim().slice(0, 240) : defaults.address;

  let telegramUrl = defaults.telegramUrl;
  if (typeof obj.telegramUrl === 'string') {
    const trimmed = obj.telegramUrl.trim().slice(0, 300);
    telegramUrl = trimmed === '' ? '' : isSafeHttpUrl(trimmed) ? trimmed : defaults.telegramUrl;
  }

  let whatsappUrl = defaults.whatsappUrl;
  if (typeof obj.whatsappUrl === 'string') {
    const trimmed = obj.whatsappUrl.trim().slice(0, 300);
    whatsappUrl = trimmed === '' ? '' : isSafeHttpUrl(trimmed) ? trimmed : defaults.whatsappUrl;
  }

  const consultationNote =
    typeof obj.consultationNote === 'string'
      ? obj.consultationNote.trim().slice(0, 400)
      : defaults.consultationNote;

  return {
    phone,
    workingHours,
    address,
    telegramUrl,
    whatsappUrl,
    consultationNote,
  };
}

function sanitizeCheckoutSettings(raw: unknown): CheckoutSettings {
  const defaults = DEFAULT_SITE_SETTINGS.checkoutSettings;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...defaults };
  }
  const obj = raw as Record<string, unknown>;
  const shippingCostRaw = Number(obj.shippingCostToman);
  const thresholdRaw = Number(obj.freeShippingThresholdToman);

  const shippingCostToman =
    Number.isFinite(shippingCostRaw) && shippingCostRaw >= 0 && shippingCostRaw <= 100_000_000
      ? Math.floor(shippingCostRaw)
      : defaults.shippingCostToman;

  const freeShippingThresholdToman =
    Number.isFinite(thresholdRaw) && thresholdRaw >= 0 && thresholdRaw <= 2_000_000_000
      ? Math.floor(thresholdRaw)
      : defaults.freeShippingThresholdToman;

  return {
    shippingCostToman,
    freeShippingThresholdToman,
  };
}

export async function getPublicSiteSettings(db: D1DatabaseLike): Promise<SiteSettings> {
  await ensureSiteSettingsSchema(db);

  const rows = await db
    .prepare('SELECT key, value FROM app_meta WHERE key IN (?, ?, ?)')
    .bind(META_KEY_FEATURED, META_KEY_CONTACT, META_KEY_CHECKOUT)
    .all<{ key: string; value: string }>();

  let featuredRaw: unknown = null;
  let contactRaw: unknown = null;
  let checkoutRaw: unknown = null;

  for (const row of rows.results) {
    try {
      const parsed = JSON.parse(row.value) as unknown;
      if (row.key === META_KEY_FEATURED) featuredRaw = parsed;
      if (row.key === META_KEY_CONTACT) contactRaw = parsed;
      if (row.key === META_KEY_CHECKOUT) checkoutRaw = parsed;
    } catch {
      // Ignore malformed stored JSON and fall back to defaults
    }
  }

  return {
    featuredSection: sanitizeFeaturedSection(featuredRaw),
    storeContact: sanitizeStoreContact(contactRaw),
    checkoutSettings: sanitizeCheckoutSettings(checkoutRaw),
  };
}

export async function validateAndUpdateSiteSettings(
  db: D1DatabaseLike,
  rawInput: unknown
): Promise<{ ok: true; settings: SiteSettings } | { ok: false; status: number; error: string }> {
  await ensureSiteSettingsSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار داده‌های تنظیمات نامعتبر است.' };
  }

  const body = rawInput as {
    featuredSection?: unknown;
    storeContact?: unknown;
    checkoutSettings?: unknown;
  };

  if (
    body.featuredSection === undefined &&
    body.storeContact === undefined &&
    body.checkoutSettings === undefined
  ) {
    return { ok: false, status: 400, error: 'حداقل یکی از بخش‌های تنظیمات باید ارسال شود.' };
  }

  const current = await getPublicSiteSettings(db);
  let nextFeatured = current.featuredSection;
  let nextContact = current.storeContact;
  let nextCheckout = current.checkoutSettings;

  if (body.featuredSection !== undefined) {
    if (
      !body.featuredSection ||
      typeof body.featuredSection !== 'object' ||
      Array.isArray(body.featuredSection)
    ) {
      return { ok: false, status: 400, error: 'تنظیمات بخش پیشنهادهای ویژه نامعتبر است.' };
    }
    const f = body.featuredSection as Record<string, unknown>;
    if (typeof f.enabled !== 'boolean') {
      return { ok: false, status: 400, error: 'وضعیت فعال‌سازی بخش پیشنهادهای ویژه نامعتبر است.' };
    }
    const title = typeof f.title === 'string' ? f.title.trim().slice(0, 120) : '';
    if (!title) {
      return { ok: false, status: 400, error: 'عنوان بخش پیشنهادهای ویژه نمی‌تواند خالی باشد.' };
    }
    const subtitle = typeof f.subtitle === 'string' ? f.subtitle.trim().slice(0, 240) : '';
    const limitNum = typeof f.limit === 'number' ? f.limit : Number(f.limit);
    if (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 12) {
      return {
        ok: false,
        status: 400,
        error: 'تعداد نمایش کالاهای ویژه باید عددی صحیح بین ۱ تا ۱۲ باشد.',
      };
    }

    nextFeatured = {
      enabled: f.enabled,
      title,
      subtitle,
      limit: limitNum,
    };
  }

  if (body.storeContact !== undefined) {
    if (
      !body.storeContact ||
      typeof body.storeContact !== 'object' ||
      Array.isArray(body.storeContact)
    ) {
      return { ok: false, status: 400, error: 'تنظیمات اطلاعات تماس فروشگاه نامعتبر است.' };
    }
    const c = body.storeContact as Record<string, unknown>;
    const phone = typeof c.phone === 'string' ? c.phone.trim().slice(0, 60) : '';
    if (!phone) {
      return { ok: false, status: 400, error: 'شماره تماس فروشگاه نمی‌تواند خالی باشد.' };
    }
    const workingHours =
      typeof c.workingHours === 'string' ? c.workingHours.trim().slice(0, 120) : '';
    const address = typeof c.address === 'string' ? c.address.trim().slice(0, 240) : '';
    const consultationNote =
      typeof c.consultationNote === 'string' ? c.consultationNote.trim().slice(0, 400) : '';

    const telegramUrl =
      typeof c.telegramUrl === 'string' ? c.telegramUrl.trim().slice(0, 300) : '';
    if (telegramUrl && !isSafeHttpUrl(telegramUrl)) {
      return {
        ok: false,
        status: 400,
        error: 'لینک تلگرام نامعتبر است و باید با https:// یا http:// شروع شود.',
      };
    }

    const whatsappUrl =
      typeof c.whatsappUrl === 'string' ? c.whatsappUrl.trim().slice(0, 300) : '';
    if (whatsappUrl && !isSafeHttpUrl(whatsappUrl)) {
      return {
        ok: false,
        status: 400,
        error: 'لینک واتساپ یا ایتا نامعتبر است و باید با https:// یا http:// شروع شود.',
      };
    }

    nextContact = {
      phone,
      workingHours,
      address,
      telegramUrl,
      whatsappUrl,
      consultationNote,
    };
  }

  if (body.checkoutSettings !== undefined) {
    if (
      !body.checkoutSettings ||
      typeof body.checkoutSettings !== 'object' ||
      Array.isArray(body.checkoutSettings)
    ) {
      return { ok: false, status: 400, error: 'تنظیمات ارسال و تسویه حساب نامعتبر است.' };
    }
    const ch = body.checkoutSettings as Record<string, unknown>;
    const shippingCostNum =
      typeof ch.shippingCostToman === 'number'
        ? ch.shippingCostToman
        : Number(ch.shippingCostToman);
    if (
      !Number.isInteger(shippingCostNum) ||
      shippingCostNum < 0 ||
      shippingCostNum > 100_000_000
    ) {
      return {
        ok: false,
        status: 400,
        error: 'هزینه ارسال باید عددی صحیح و غیرمنفی (به تومان) باشد.',
      };
    }

    const thresholdNum =
      typeof ch.freeShippingThresholdToman === 'number'
        ? ch.freeShippingThresholdToman
        : Number(ch.freeShippingThresholdToman);
    if (
      !Number.isInteger(thresholdNum) ||
      thresholdNum < 0 ||
      thresholdNum > 2_000_000_000
    ) {
      return {
        ok: false,
        status: 400,
        error: 'حداقل مبلغ ارسال رایگان باید عددی صحیح و غیرمنفی (به تومان) باشد.',
      };
    }

    nextCheckout = {
      shippingCostToman: shippingCostNum,
      freeShippingThresholdToman: thresholdNum,
    };
  }

  const now = new Date().toISOString();
  const upsertSql = `INSERT INTO app_meta (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at`;

  await db.batch([
    db.prepare(upsertSql).bind(META_KEY_FEATURED, JSON.stringify(nextFeatured), now),
    db.prepare(upsertSql).bind(META_KEY_CONTACT, JSON.stringify(nextContact), now),
    db.prepare(upsertSql).bind(META_KEY_CHECKOUT, JSON.stringify(nextCheckout), now),
  ]);

  return {
    ok: true,
    settings: {
      featuredSection: nextFeatured,
      storeContact: nextContact,
      checkoutSettings: nextCheckout,
    },
  };
}

