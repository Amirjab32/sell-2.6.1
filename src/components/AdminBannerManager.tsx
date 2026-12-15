import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Package,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MEGA_MENU_CATEGORIES, STORE_CONTACT } from '../lib/categories';
import { DEFAULT_HERO_BANNERS } from '../lib/default-banners';
import { toPersianDigits } from '../lib/format';
import { AdminOrdersManager } from './AdminOrdersManager';
import { AdminProductManager } from './AdminProductManager';
import { AdminSiteSettings } from './AdminSiteSettings';
import type {
  AdminBanner,
  BannerTargetType,
  CatalogResponse,
  PublicProduct,
  SiteSettings,
} from '../types/catalog';

const ADMIN_SESSION_STORAGE_KEY = 'exo_admin_session_token';

interface AdminBannerManagerProps {
  onNavigateHome: () => void;
  onBannersChanged: () => void;
  onSettingsUpdated?: (settings: SiteSettings) => void;
}

const TARGET_TYPE_OPTIONS: Array<{ value: BannerTargetType; label: string; hint: string }> = [
  { value: 'category', label: 'اتصال به تب دسته‌بندی سایت', hint: 'با کلیک روی بنر، تب دسته انتخابی باز می‌شود' },
  { value: 'brand', label: 'اتصال به فیلتر برند', hint: 'محصولات برند انتخابی را در کاتالوگ نمایش می‌دهد' },
  { value: 'product', label: 'اتصال به صفحه محصول مشخص', hint: 'خریدار را مستقیماً به صفحه آن کالا می‌برد' },
  { value: 'search', label: 'اتصال به نتیجه جستجوی خاص', hint: 'عبارت دلخواه را در کاتالوگ جستجو می‌کند' },
  { value: 'url', label: 'اتصال به هر صفحه یا مسیر دلخواه سایت', hint: 'یکی از صفحات آماده سایت را انتخاب کنید یا نشانی هر صفحه را بنویسید' },
  { value: 'none', label: 'فقط نمایش تصویر (بدون کلیک)', hint: 'بنر فقط نمایشی است و لینکی ندارد' },
];

const SITE_PAGE_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'همه کالاهای موجود', value: '/?onlyAvailable=true' },
  { label: 'ارزان‌ترین محصولات', value: '/?sort=cheapest' },
  { label: 'جدیدترین محصولات', value: '/?sort=newest' },
  { label: 'مشاوره خرید و اسمبل', value: '/?action=consultation' },
  { label: 'صفحه اصلی فروشگاه', value: '/' },
];

function getTargetSummaryLabel(banner: AdminBanner): string {
  switch (banner.target_type) {
    case 'category':
      return banner.target_value ? `تب دسته: ${banner.target_value}` : 'دسته نامشخص';
    case 'brand':
      return banner.target_value ? `برند: ${banner.target_value}` : 'برند نامشخص';
    case 'product':
      return banner.target_value ? `محصول: ${banner.target_value}` : 'محصول نامشخص';
    case 'search':
      return banner.target_value ? `جستجو: «${banner.target_value}»` : 'جستجو نامشخص';
    case 'url':
      return banner.target_value ? `لینک: ${banner.target_value}` : 'لینک نامشخص';
    case 'none':
    default:
      return 'فقط نمایشی (بدون لینک)';
  }
}

/**
 * Optimizes uploaded raster images on an HTML canvas so banners upload fast and fit D1 safely.
 * SVGs and already-compact images are preserved cleanly.
 */
async function prepareBannerImageDataUrl(file: File): Promise<{ dataUrl: string; summary: string }> {
  const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('خواندن فایل تصویر ناموفق بود.'));
    reader.readAsDataURL(file);
  });

  if (isSvg) {
    if (rawDataUrl.length > 1_300_000) {
      throw new Error('حجم فایل برداری بیش از حد مجاز است.');
    }
    return {
      dataUrl: rawDataUrl,
      summary: `${Math.max(1, Math.round(file.size / 1024))} کیلوبایت`,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('فایل انتخاب‌شده یک تصویر معتبر نیست.'));
    el.src = rawDataUrl;
  });

  const maxWidth = 1600;
  const maxHeight = 720;
  let targetW = img.naturalWidth || 1280;
  let targetH = img.naturalHeight || 360;

  if (targetW > maxWidth) {
    const ratio = maxWidth / targetW;
    targetW = maxWidth;
    targetH = Math.round(targetH * ratio);
  }
  if (targetH > maxHeight) {
    const ratio = maxHeight / targetH;
    targetH = maxHeight;
    targetW = Math.round(targetW * ratio);
  }

  // Keep already-small raster files untouched if under 380KB and within bounds
  if (rawDataUrl.length <= 520_000 && img.naturalWidth <= maxWidth && img.naturalHeight <= maxHeight) {
    return {
      dataUrl: rawDataUrl,
      summary: `${img.naturalWidth}×${img.naturalHeight} · ${Math.max(1, Math.round(file.size / 1024))} کیلوبایت`,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, targetW);
  canvas.height = Math.max(1, targetH);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: rawDataUrl,
      summary: `${Math.max(1, Math.round(file.size / 1024))} کیلوبایت`,
    };
  }

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let optimized = canvas.toDataURL('image/webp', 0.88);
  if (!optimized.startsWith('data:image/webp')) {
    optimized = canvas.toDataURL('image/jpeg', 0.88);
  }
  if (optimized.length > 1_250_000) {
    optimized = canvas.toDataURL('image/jpeg', 0.78);
  }
  if (optimized.length > 1_350_000) {
    throw new Error('حجم تصویر حتی پس از فشرده‌سازی زیاد است. لطفاً تصویر کم‌حجم‌تری انتخاب کنید.');
  }

  const approxKb = Math.max(1, Math.round((optimized.length * 0.75) / 1024));
  return {
    dataUrl: optimized,
    summary: `${canvas.width}×${canvas.height} · بهینه‌شده به ${approxKb} کیلوبایت`,
  };
}

export function AdminBannerManager({
  onNavigateHome,
  onBannersChanged,
  onSettingsUpdated,
}: AdminBannerManagerProps) {
  const [sessionToken, setSessionToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY) ?? '';
  });
  const [passwordConfigured, setPasswordConfigured] = useState<boolean | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'products' | 'banners' | 'orders' | 'settings'>('products');

  // Change password state inside dashboard
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmNewPassInput, setConfirmNewPassInput] = useState('');
  const [changePassError, setChangePassError] = useState<string | null>(null);
  const [changePassSuccess, setChangePassSuccess] = useState<string | null>(null);
  const [changePassSaving, setChangePassSaving] = useState(false);

  // Banner list & catalog facets for no-code target selectors
  const [banners, setBanners] = useState<AdminBanner[]>([]);
  const [loadingBanners, setLoadingBanners] = useState(false);
  const [catalogFacets, setCatalogFacets] = useState<{
    categories: string[];
    brands: string[];
    products: PublicProduct[];
  }>({ categories: [], brands: [], products: [] });

  // Form states (Add / Edit)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [imageMode, setImageMode] = useState<'upload' | 'url'>('upload');
  const [imageUrl, setImageUrl] = useState('');
  const [imageInfo, setImageInfo] = useState('');
  const [targetType, setTargetType] = useState<BannerTargetType>('category');
  const [targetValue, setTargetValue] = useState<string>(MEGA_MENU_CATEGORIES[0]?.categoryFilter ?? '');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [seedingDefaults, setSeedingDefaults] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryOptions = useMemo(() => {
    const merged = new Set<string>(MEGA_MENU_CATEGORIES.map((c) => c.categoryFilter));
    for (const cat of catalogFacets.categories) {
      merged.add(cat);
    }
    return Array.from(merged);
  }, [catalogFacets.categories]);

  const brandOptions = useMemo(() => {
    const merged = new Set<string>();
    for (const cat of MEGA_MENU_CATEGORIES) {
      for (const b of cat.brands) merged.add(b);
    }
    for (const b of catalogFacets.brands) merged.add(b);
    return Array.from(merged).sort();
  }, [catalogFacets.brands]);

  const checkAuthBootstrap = useCallback(async () => {
    setAuthChecking(true);
    setAuthError(null);
    try {
      const statusRes = await fetch('/api/admin/auth-status');
      if (statusRes.ok) {
        const statusJson = (await statusRes.json()) as { configured: boolean };
        setPasswordConfigured(Boolean(statusJson.configured));
      }

      const stored =
        typeof window !== 'undefined'
          ? (window.sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY) ?? '').trim()
          : '';

      if (stored) {
        const verifyRes = await fetch('/api/admin/verify', {
          method: 'POST',
          headers: { 'X-Admin-Session': stored },
        });
        if (verifyRes.ok) {
          setSessionToken(stored);
          setIsAuthenticated(true);
          return;
        }
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
        }
        setSessionToken('');
      }
      setIsAuthenticated(false);
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
      setIsAuthenticated(false);
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    checkAuthBootstrap();
  }, [checkAuthBootstrap]);

  const handleSetupPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (passwordInput.length < 8) {
      setAuthError('رمز عبور باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setAuthError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/setup-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const json = (await res.json()) as { sessionToken?: string; error?: string };
      if (!res.ok || !json.sessionToken) {
        setAuthError(json.error || 'خطا در ثبت رمز عبور مدیر.');
        if (res.status === 409) {
          setPasswordConfigured(true);
        }
        return;
      }

      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, json.sessionToken);
      }
      setSessionToken(json.sessionToken);
      setPasswordConfigured(true);
      setPasswordInput('');
      setConfirmPasswordInput('');
      setIsAuthenticated(true);
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLoginPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!passwordInput) {
      setAuthError('لطفاً رمز عبور مدیر را وارد کنید.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const json = (await res.json()) as { sessionToken?: string; error?: string };
      if (!res.ok || !json.sessionToken) {
        setAuthError(json.error || 'رمز عبور اشتباه است.');
        return;
      }

      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, json.sessionToken);
      }
      setSessionToken(json.sessionToken);
      setPasswordInput('');
      setIsAuthenticated(true);
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const loadAdminData = useCallback(async (activeToken: string) => {
    setLoadingBanners(true);
    try {
      const [bannersRes, catalogRes] = await Promise.all([
        fetch('/api/admin/banners', {
          headers: { 'X-Admin-Session': activeToken },
        }),
        fetch('/api/catalog?limit=100&sort=in_stock_first'),
      ]);

      if (bannersRes.status === 401) {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
        }
        setSessionToken('');
        setIsAuthenticated(false);
        return;
      }

      if (bannersRes.ok) {
        const bJson = (await bannersRes.json()) as { items: AdminBanner[] };
        setBanners(bJson.items);
      }

      if (catalogRes.ok) {
        const cJson = (await catalogRes.json()) as CatalogResponse;
        setCatalogFacets({
          categories: cJson.facets.categories.map((c) => c.name),
          brands: cJson.facets.brands.map((b) => b.name),
          products: cJson.items,
        });
      }
    } finally {
      setLoadingBanners(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && sessionToken) {
      loadAdminData(sessionToken);
    }
  }, [isAuthenticated, sessionToken, loadAdminData]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setImageMode('upload');
    setImageUrl('');
    setImageInfo('');
    setTargetType('category');
    setTargetValue(categoryOptions[0] ?? '');
    setIsActive(true);
    setFormError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFilePicked = async (file: File | null | undefined) => {
    if (!file) return;
    setFormError(null);
    setFormSuccess(null);
    try {
      const { dataUrl, summary } = await prepareBannerImageDataUrl(file);
      setImageUrl(dataUrl);
      setImageInfo(summary);
      if (!title.trim()) {
        const baseName = file.name.replace(/\.[^.]+$/, '');
        setTitle(baseName);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در آماده‌سازی تصویر.');
    }
  };

  const handleTargetTypeChange = (nextType: BannerTargetType) => {
    setTargetType(nextType);
    if (nextType === 'category') {
      setTargetValue(categoryOptions[0] ?? '');
    } else if (nextType === 'brand') {
      setTargetValue(brandOptions[0] ?? '');
    } else if (nextType === 'product') {
      setTargetValue(catalogFacets.products[0]?.slug ?? '');
    } else {
      setTargetValue('');
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!imageUrl.trim()) {
      setFormError('لطفاً ابتدا یک تصویر بنر آپلود کنید یا آدرس آن را وارد نمایید.');
      return;
    }
    if (targetType !== 'none' && !targetValue.trim()) {
      setFormError('لطفاً مقصد اتصال بنر را انتخاب یا وارد کنید.');
      return;
    }

    setSaving(true);
    try {
      const endpoint = editingId
        ? `/api/admin/banners/${encodeURIComponent(editingId)}`
        : '/api/admin/banners';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({
          title: title.trim(),
          image_url: imageUrl.trim(),
          target_type: targetType,
          target_value: targetType === 'none' ? '' : targetValue.trim(),
          is_active: isActive,
        }),
      });

      const json = (await res.json()) as { item?: AdminBanner; error?: string };
      if (!res.ok) {
        setFormError(json.error || 'خطا در ذخیره‌سازی بنر.');
        return;
      }

      setFormSuccess(editingId ? 'بنر با موفقیت ویرایش شد.' : 'بنر جدید با موفقیت اضافه شد.');
      resetForm();
      await loadAdminData(sessionToken);
      onBannersChanged();
    } catch {
      setFormError('خطا در ارتباط با سرور هنگام ذخیره بنر.');
    } finally {
      setSaving(false);
    }
  };

  const startEditBanner = (banner: AdminBanner) => {
    setEditingId(banner.id);
    setTitle(banner.title);
    setImageMode(banner.image_url.startsWith('/api/banners/image/') ? 'upload' : 'url');
    setImageUrl(banner.image_url);
    setImageInfo('تصویر فعلی بنر');
    setTargetType(banner.target_type);
    setTargetValue(banner.target_value);
    setIsActive(banner.is_active);
    setFormError(null);
    setFormSuccess(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleActive = async (banner: AdminBanner) => {
    try {
      const res = await fetch(`/api/admin/banners/${encodeURIComponent(banner.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({ is_active: !banner.is_active }),
      });
      if (res.ok) {
        await loadAdminData(sessionToken);
        onBannersChanged();
      }
    } catch {
      // ignore transient error
    }
  };

  const handleDeleteBanner = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/banners/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-Admin-Session': sessionToken },
      });
      if (res.ok) {
        setConfirmDeleteId(null);
        if (editingId === id) {
          resetForm();
        }
        await loadAdminData(sessionToken);
        onBannersChanged();
      }
    } catch {
      // ignore transient error
    }
  };

  const handleMoveBanner = async (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= banners.length) return;
    const reordered = [...banners];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIdx, 0, moved);
    setBanners(reordered);

    try {
      const res = await fetch('/api/admin/banners/reorder', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({ ids: reordered.map((b) => b.id) }),
      });
      if (res.ok) {
        const json = (await res.json()) as { items: AdminBanner[] };
        setBanners(json.items);
        onBannersChanged();
      }
    } catch {
      await loadAdminData(sessionToken);
    }
  };

  const handleSeedDefaultBanners = async () => {
    setSeedingDefaults(true);
    setFormError(null);
    setFormSuccess(null);
    try {
      for (let i = 0; i < DEFAULT_HERO_BANNERS.length; i++) {
        const b = DEFAULT_HERO_BANNERS[i];
        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Admin-Session': sessionToken,
          },
          body: JSON.stringify({
            title: b.title,
            image_url: b.image_url,
            target_type: b.target_type,
            target_value: b.target_value,
            sort_order: i,
            is_active: true,
          }),
        });
        if (!res.ok) {
          throw new Error('خطا در بارگذاری بنرهای پیش‌فرض');
        }
      }
      await loadAdminData(sessionToken);
      onBannersChanged();
      setFormSuccess('۳ بنر پیش‌فرض فروشگاه با موفقیت اضافه شدند.');
    } catch {
      setFormError('خطا در افزودن بنرهای پیش‌فرض.');
    } finally {
      setSeedingDefaults(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (sessionToken) {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { 'X-Admin-Session': sessionToken },
        });
      }
    } catch {
      // Clear local session regardless
    }
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    }
    setSessionToken('');
    setPasswordInput('');
    setConfirmPasswordInput('');
    setIsAuthenticated(false);
    setBanners([]);
  };

  const handleSessionExpired = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    }
    setSessionToken('');
    setIsAuthenticated(false);
    setBanners([]);
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePassError(null);
    setChangePassSuccess(null);

    if (!currentPassInput) {
      setChangePassError('لطفاً رمز عبور فعلی را وارد کنید.');
      return;
    }
    if (newPassInput.length < 8) {
      setChangePassError('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (newPassInput !== confirmNewPassInput) {
      setChangePassError('رمز عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }

    setChangePassSaving(true);
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({
          currentPassword: currentPassInput,
          newPassword: newPassInput,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setChangePassError(json.error || 'خطا در تغییر رمز عبور.');
        return;
      }

      setCurrentPassInput('');
      setNewPassInput('');
      setConfirmNewPassInput('');
      setChangePassSuccess('رمز عبور مدیر با موفقیت تغییر یافت و سایر نشست‌ها بسته شدند.');
    } catch {
      setChangePassError('خطا در ارتباط با سرور.');
    } finally {
      setChangePassSaving(false);
    }
  };

  if (authChecking) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-8 space-y-3">
          <div className="mx-auto h-10 w-10 rounded-xl bg-[var(--exo-surface-2)] animate-pulse" />
          <p className="text-sm text-[var(--exo-text-body)]">در حال بررسی دسترسی مدیریت...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const isFirstTimeSetup = passwordConfigured === false;

    return (
      <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
        <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] p-6 sm:p-8 shadow-[var(--exo-card-shadow)] space-y-6">
          <div className="space-y-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#111827] border border-[#253145] text-white">
              {isFirstTimeSetup ? (
                <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Lock className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              )}
            </div>
            <h1 className="text-lg font-extrabold text-[var(--exo-text-primary)]">
              {isFirstTimeSetup
                ? `تنظیم رمز عبور مدیر ${STORE_CONTACT.brandName}`
                : `ورود به پنل مدیریت ${STORE_CONTACT.brandName}`}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--exo-text-muted)] leading-relaxed">
              {isFirstTimeSetup
                ? 'در اولین ورود، رمز عبور اختصاصی خود را تعیین کنید. این رمز به صورت رمزنگاری‌شده در پایگاه‌داده ذخیره می‌شود و خریداران هیچ دسترسی به این بخش ندارند.'
                : 'برای مدیریت بنرها رمز عبور خود را وارد کنید. پس از ۵ بار تلاش ناموفق، ورود موقتاً مسدود می‌شود.'}
            </p>
          </div>

          <form
            onSubmit={isFirstTimeSetup ? handleSetupPassword : handleLoginPassword}
            className="space-y-4"
          >
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="admin-password-input"
                  className="block text-xs font-semibold text-[var(--exo-text-body)]"
                >
                  {isFirstTimeSetup ? 'رمز عبور جدید مدیر (حداقل ۸ کاراکتر)' : 'رمز عبور مدیر'}
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-[11px] text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] cursor-pointer"
                >
                  {showPassword ? 'مخفی کردن' : 'نمایش رمز'}
                </button>
              </div>
              <input
                id="admin-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isFirstTimeSetup ? 'new-password' : 'current-password'}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder={isFirstTimeSetup ? 'یک رمز عبور قوی انتخاب کنید' : 'رمز عبور مدیر را وارد کنید'}
                dir="ltr"
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>

            {isFirstTimeSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1.5"
                >
                  تکرار رمز عبور
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="رمز عبور را دوباره وارد کنید"
                  dir="ltr"
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </div>
            )}

            {authError && (
              <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--exo-danger-text)] leading-relaxed">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {authSubmitting
                ? 'در حال بررسی...'
                : isFirstTimeSetup
                  ? 'ثبت امن رمز عبور و ورود به پنل'
                  : 'ورود به مدیریت بنرها'}
            </button>
          </form>

          <div className="pt-4 border-t border-[var(--exo-divider)] text-center">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] transition-colors cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>بازگشت به فروشگاه</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Top Admin Header */}
      <div className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-base sm:text-lg font-extrabold text-[var(--exo-text-primary)]">
            پنل مدیریت {STORE_CONTACT.brandName}
          </h1>
          <p className="text-xs text-[var(--exo-text-muted)]">
            مدیریت محصولات و سئو، بنرهای صفحه اصلی، سفارش‌های مشتریان و تنظیمات ارسال و تماس.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setChangePassOpen((prev) => !prev);
              setChangePassError(null);
              setChangePassSuccess(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>تغییر رمز عبور</span>
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:bg-[var(--exo-surface)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>مشاهده فروشگاه</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs font-medium text-[var(--exo-text-muted)] hover:border-[var(--exo-danger-border)] hover:text-[var(--exo-danger-text)] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {changePassOpen && (
        <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
            <h2 className="text-sm font-bold text-[var(--exo-text-primary)] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              <span>تغییر رمز عبور مدیر</span>
            </h2>
            <button
              type="button"
              onClick={() => setChangePassOpen(false)}
              className="text-xs text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] cursor-pointer"
            >
              بستن
            </button>
          </div>
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label
                htmlFor="current-pass"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                رمز عبور فعلی
              </label>
              <input
                id="current-pass"
                type="password"
                dir="ltr"
                value={currentPassInput}
                onChange={(e) => setCurrentPassInput(e.target.value)}
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="new-pass"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                رمز جدید (حداقل ۸ کاراکتر)
              </label>
              <input
                id="new-pass"
                type="password"
                dir="ltr"
                value={newPassInput}
                onChange={(e) => setNewPassInput(e.target.value)}
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="confirm-new-pass"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                تکرار رمز جدید
              </label>
              <input
                id="confirm-new-pass"
                type="password"
                dir="ltr"
                value={confirmNewPassInput}
                onChange={(e) => setConfirmNewPassInput(e.target.value)}
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={changePassSaving}
              className="rounded-xl bg-[var(--exo-accent)] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {changePassSaving ? 'در حال ذخیره...' : 'ذخیره رمز جدید'}
            </button>
          </form>
          {changePassError && (
            <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2 text-xs text-[var(--exo-danger-text)]">
              {changePassError}
            </div>
          )}
          {changePassSuccess && (
            <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-3.5 py-2 text-xs text-[var(--exo-accent-text)]">
              {changePassSuccess}
            </div>
          )}
        </section>
      )}

      {/* Four-Tab Navigation Bar */}
      <nav
        aria-label="بخش‌های پنل مدیریت"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] w-fit"
      >
        <button
          type="button"
          onClick={() => setActiveTab('products')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'products'
              ? 'bg-[var(--exo-accent)] text-white shadow-sm'
              : 'text-[var(--exo-text-body)] hover:text-[var(--exo-text-primary)] hover:bg-[var(--exo-surface-2)]'
          }`}
        >
          <Package className="w-4 h-4" aria-hidden="true" />
          <span>مدیریت محصولات و سئو</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('banners')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'banners'
              ? 'bg-[var(--exo-accent)] text-white shadow-sm'
              : 'text-[var(--exo-text-body)] hover:text-[var(--exo-text-primary)] hover:bg-[var(--exo-surface-2)]'
          }`}
        >
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
          <span>مدیریت بنرها</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'orders'
              ? 'bg-[var(--exo-accent)] text-white shadow-sm'
              : 'text-[var(--exo-text-body)] hover:text-[var(--exo-text-primary)] hover:bg-[var(--exo-surface-2)]'
          }`}
        >
          <ClipboardList className="w-4 h-4" aria-hidden="true" />
          <span>سفارش‌ها</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-[var(--exo-accent)] text-white shadow-sm'
              : 'text-[var(--exo-text-body)] hover:text-[var(--exo-text-primary)] hover:bg-[var(--exo-surface-2)]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          <span>تنظیمات ویترین و تماس</span>
        </button>
      </nav>

      {activeTab === 'products' ? (
        <AdminProductManager
          sessionToken={sessionToken}
          onUnauthorized={handleSessionExpired}
          onCatalogUpdated={() => loadAdminData(sessionToken)}
        />
      ) : activeTab === 'orders' ? (
        <AdminOrdersManager
          sessionToken={sessionToken}
          onUnauthorized={handleSessionExpired}
        />
      ) : activeTab === 'settings' ? (
        <AdminSiteSettings
          sessionToken={sessionToken}
          onUnauthorized={handleSessionExpired}
          onSettingsUpdated={onSettingsUpdated}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Right Column: Add / Edit Banner Form */}
        <section className="lg:col-span-5 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
            <h2 className="text-sm font-bold text-[var(--exo-text-primary)] flex items-center gap-2">
              {editingId ? (
                <Edit3 className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              ) : (
                <Plus className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              )}
              <span>{editingId ? 'ویرایش بنر انتخابی' : 'افزودن بنر جدید'}</span>
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] cursor-pointer"
              >
                انصراف
              </button>
            )}
          </div>

          <form onSubmit={handleSaveBanner} className="space-y-4">
            {/* Image Source Mode Switch */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--exo-surface-2)]">
              <button
                type="button"
                onClick={() => setImageMode('upload')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  imageMode === 'upload'
                    ? 'bg-[var(--exo-surface)] text-[var(--exo-text-primary)] shadow-sm'
                    : 'text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)]'
                }`}
              >
                آپلود تصویر از سیستم
              </button>
              <button
                type="button"
                onClick={() => setImageMode('url')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  imageMode === 'url'
                    ? 'bg-[var(--exo-surface)] text-[var(--exo-text-primary)] shadow-sm'
                    : 'text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)]'
                }`}
              >
                وارد کردن آدرس تصویر
              </button>
            </div>

            {imageMode === 'upload' ? (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif,image/svg+xml"
                  onChange={(e) => handleFilePicked(e.target.files?.[0])}
                  className="sr-only"
                  id="banner-file-upload"
                />
                <label
                  htmlFor="banner-file-upload"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleFilePicked(e.dataTransfer.files?.[0]);
                  }}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-4 py-5 text-center hover:border-[var(--exo-accent)] hover:bg-[var(--exo-accent-soft)] transition-colors cursor-pointer"
                >
                  <Upload className="w-6 h-6 text-[var(--exo-accent)]" aria-hidden="true" />
                  <div className="text-xs font-semibold text-[var(--exo-text-primary)]">
                    برای انتخاب فایل کلیک کنید یا تصویر را اینجا بکشید
                  </div>
                  <div className="text-[11px] text-[var(--exo-text-muted)]">
                    ابعاد پیشنهادی: ۱۲۸۰×۳۶۰ پیکسل (فشرده‌سازی خودکار انجام می‌شود)
                  </div>
                </label>
                {imageInfo && (
                  <div className="mt-1.5 text-[11px] text-[var(--exo-accent-text)] font-medium">
                    {imageInfo}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <label
                    htmlFor="banner-image-url"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                  >
                    آدرس مستقیم تصویر
                  </label>
                  <input
                    id="banner-image-url"
                    type="text"
                    dir="ltr"
                    value={imageUrl}
                    onChange={(e) => {
                      setImageUrl(e.target.value);
                      setImageInfo('');
                    }}
                    placeholder="https://... یا /images/banner-gpu.svg"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>
                <div className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-2.5 space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--exo-text-body)]">
                    بنرهای آماده داخل پروژه (انتخاب سریع یا دانلود):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DEFAULT_HERO_BANNERS.map((preset, idx) => (
                      <div
                        key={preset.id}
                        className="inline-flex items-center rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setImageUrl(preset.image_url);
                            setImageInfo('تصویر آماده پروژه');
                            if (!title.trim()) setTitle(preset.title);
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium text-[var(--exo-text-body)] hover:text-[var(--exo-accent-text)] hover:bg-[var(--exo-accent-soft)] transition-colors cursor-pointer"
                        >
                          بنر {toPersianDigits(idx + 1)}
                        </button>
                        <a
                          href={preset.image_url}
                          download
                          aria-label={`دانلود ${preset.title}`}
                          title={`دانلود فایل ${preset.image_url}`}
                          className="border-r border-[var(--exo-border)] px-1.5 py-1 text-[var(--exo-text-muted)] hover:text-[var(--exo-accent-text)] hover:bg-[var(--exo-surface-2)] transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Live Wide Preview */}
            {imageUrl && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--exo-text-muted)]">
                  پیش‌نمایش اسلایدر:
                </div>
                <div className="relative aspect-[16/5] w-full rounded-xl overflow-hidden border border-[var(--exo-border)] bg-[var(--exo-surface)]">
                  <img
                    src={imageUrl}
                    alt={title || 'پیش‌نمایش بنر'}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute bottom-1.5 inset-x-0 flex justify-center gap-1">
                    <span className="h-1 w-5 rounded-full bg-emerald-500 ring-1 ring-white/80" />
                    <span className="h-1 w-3 rounded-full bg-slate-900/30 ring-1 ring-white/60" />
                  </div>
                </div>
              </div>
            )}

            {/* Title / Alt */}
            <div>
              <label
                htmlFor="banner-title-input"
                className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
              >
                عنوان بنر (برای دسترسی‌پذیری و مدیریت)
              </label>
              <input
                id="banner-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثلاً: جشنواره کارت‌های گرافیک RTX"
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>

            {/* No-Code Tab/Link Connector */}
            <div className="rounded-xl bg-[var(--exo-surface-2)] border border-[var(--exo-border)] p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--exo-text-primary)]">
                <Link2 className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
                <span>اتصال بنر به تب یا بخش سایت</span>
              </div>

              <div>
                <label
                  htmlFor="banner-target-type"
                  className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
                >
                  نوع مقصد
                </label>
                <select
                  id="banner-target-type"
                  value={targetType}
                  onChange={(e) => handleTargetTypeChange(e.target.value as BannerTargetType)}
                  className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                >
                  {TARGET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-[var(--exo-text-muted)]">
                  {TARGET_TYPE_OPTIONS.find((o) => o.value === targetType)?.hint}
                </p>
              </div>

              {targetType === 'category' && (
                <div>
                  <label
                    htmlFor="banner-target-category"
                    className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
                  >
                    انتخاب تب دسته‌بندی
                  </label>
                  <select
                    id="banner-target-category"
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetType === 'brand' && (
                <div>
                  <label
                    htmlFor="banner-target-brand"
                    className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
                  >
                    انتخاب برند
                  </label>
                  <select
                    id="banner-target-brand"
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                  >
                    {brandOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetType === 'product' && (
                <div>
                  <label
                    htmlFor="banner-target-product"
                    className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
                  >
                    انتخاب محصول از کاتالوگ
                  </label>
                  {catalogFacets.products.length > 0 ? (
                    <select
                      id="banner-target-product"
                      value={targetValue}
                      onChange={(e) => setTargetValue(e.target.value)}
                      className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                    >
                      {catalogFacets.products.map((prod) => (
                        <option key={prod.id} value={prod.slug}>
                          {prod.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="banner-target-product"
                      type="text"
                      dir="ltr"
                      value={targetValue}
                      onChange={(e) => setTargetValue(e.target.value)}
                      placeholder="اسلاگ محصول (مثلاً asus-rog-strix-rtx-4080-super-16gb)"
                      className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  )}
                </div>
              )}

              {targetType === 'search' && (
                <div>
                  <label
                    htmlFor="banner-target-search"
                    className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
                  >
                    عبارت جستجو
                  </label>
                  <input
                    id="banner-target-search"
                    type="text"
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    placeholder="مثلاً: کارت گرافیک یا OLED"
                    className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>
              )}

              {targetType === 'url' && (
                <div className="space-y-2.5">
                  <div>
                    <span className="block text-[11px] text-[var(--exo-text-muted)] mb-1.5">
                      انتخاب سریع از صفحات سایت:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {SITE_PAGE_PRESETS.map((preset) => (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setTargetValue(preset.value)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            targetValue === preset.value
                              ? 'border-[var(--exo-accent)] bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)]'
                              : 'border-[var(--exo-border)] bg-[var(--exo-surface)] text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="banner-target-url"
                      className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
                    >
                      مسیر صفحه سایت یا لینک دلخواه
                    </label>
                    <input
                      id="banner-target-url"
                      type="text"
                      dir="ltr"
                      value={targetValue}
                      onChange={(e) => setTargetValue(e.target.value)}
                      placeholder="/product/... یا /?onlyAvailable=true یا https://..."
                      className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Active Toggle */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-semibold text-[var(--exo-text-primary)]">
                نمایش در اسلایدر صفحه اصلی
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                onClick={() => setIsActive((prev) => !prev)}
                className={`h-6 w-11 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                  isActive
                    ? 'bg-[var(--exo-accent)] justify-start'
                    : 'bg-[var(--exo-border)] justify-end'
                }`}
              >
                <span className="h-5 w-5 rounded-full bg-white shadow-sm" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--exo-danger-text)]">
                {formError}
              </div>
            )}

            {formSuccess && (
              <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--exo-accent-text)] flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                <span>{formSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'در حال ذخیره‌سازی...' : editingId ? 'ذخیره تغییرات بنر' : 'افزودن به اسلایدر'}
            </button>
          </form>
        </section>

        {/* Left Column: Current Banners List */}
        <section className="lg:col-span-7 rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
            <h2 className="text-sm font-bold text-[var(--exo-text-primary)]">
              بنرهای ثبت‌شده ({toPersianDigits(banners.length)})
            </h2>
            <span className="text-xs text-[var(--exo-text-muted)]">
              ترتیب از بالا به پایین نمایش داده می‌شود
            </span>
          </div>

          {loadingBanners ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-24 rounded-xl bg-[var(--exo-surface-2)] animate-pulse" />
              ))}
            </div>
          ) : banners.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-8 sm:p-10 text-center space-y-3">
              <ImagePlus className="w-8 h-8 text-[var(--exo-text-muted)] mx-auto" aria-hidden="true" />
              <div className="text-sm font-semibold text-[var(--exo-text-primary)]">
                هنوز بنری در پایگاه‌داده ثبت نشده است
              </div>
              <p className="text-xs text-[var(--exo-text-muted)] max-w-md mx-auto leading-relaxed">
                در صفحه اصلی، بنرهای پیش‌فرض پروژه به‌صورت خودکار نمایش داده می‌شوند. برای ویرایش یا جایگزینی، بنر جدید اضافه کنید یا بنرهای پیش‌فرض را وارد نمایید.
              </p>
              <button
                type="button"
                disabled={seedingDefaults}
                onClick={handleSeedDefaultBanners}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--exo-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{seedingDefaults ? 'در حال افزودن...' : 'بارگذاری ۳ بنر پیش‌فرض فروشگاه'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {banners.map((banner, idx) => (
                <div
                  key={banner.id}
                  className={`rounded-xl border p-3 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-4 transition-colors ${
                    banner.is_active
                      ? 'border-[var(--exo-border)] bg-[var(--exo-surface)]'
                      : 'border-[var(--exo-border)] bg-[var(--exo-surface-2)] opacity-75'
                  }`}
                >
                  {/* Thumbnail */}
                  <div className="w-full sm:w-44 aspect-[16/5] rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] overflow-hidden shrink-0">
                    <img
                      src={banner.image_url}
                      alt={banner.title || 'بنر'}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  {/* Metadata */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[var(--exo-text-muted)]">
                      <span className="font-semibold text-[var(--exo-text-body)] tabular-nums">
                        اسلاید {toPersianDigits(idx + 1)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          banner.is_active
                            ? 'text-[var(--exo-accent-text)] font-medium'
                            : 'text-[var(--exo-text-muted)]'
                        }
                      >
                        {banner.is_active ? 'فعال' : 'مخفی'}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[var(--exo-text-primary)] truncate">
                      {banner.title || 'بدون عنوان'}
                    </div>
                    <div className="text-xs text-[var(--exo-text-muted)] truncate">
                      {getTargetSummaryLabel(banner)}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 shrink-0 justify-end">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveBanner(idx, -1)}
                      aria-label="انتقال به بالا"
                      className="rounded-lg border border-[var(--exo-border)] p-1.5 text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === banners.length - 1}
                      onClick={() => handleMoveBanner(idx, 1)}
                      aria-label="انتقال به پایین"
                      className="rounded-lg border border-[var(--exo-border)] p-1.5 text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(banner)}
                      aria-label={banner.is_active ? 'مخفی کردن بنر' : 'فعال کردن بنر'}
                      title={banner.is_active ? 'مخفی کردن' : 'فعال کردن'}
                      className="rounded-lg border border-[var(--exo-border)] p-1.5 text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-accent-text)] cursor-pointer"
                    >
                      {banner.is_active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditBanner(banner)}
                      aria-label="ویرایش بنر"
                      title="ویرایش"
                      className="rounded-lg border border-[var(--exo-border)] p-1.5 text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-accent-text)] cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {confirmDeleteId === banner.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteBanner(banner.id)}
                          className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                        >
                          تایید حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-[var(--exo-border)] px-2 py-1 text-xs text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] cursor-pointer"
                        >
                          لغو
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(banner.id)}
                        aria-label="حذف بنر"
                        title="حذف"
                        className="rounded-lg border border-[var(--exo-border)] p-1.5 text-[var(--exo-text-body)] hover:border-[var(--exo-danger-border)] hover:bg-[var(--exo-danger-bg)] hover:text-[var(--exo-danger-text)] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      )}
    </div>
  );
}
