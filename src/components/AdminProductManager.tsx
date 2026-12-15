import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DownloadCloud,
  Edit3,
  Eye,
  EyeOff,
  History,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MEGA_MENU_CATEGORIES } from '../lib/categories';
import { formatSyncTimestamp, formatToman, toPersianDigits } from '../lib/format';
import { getProductImageUrl } from '../lib/image';
import type {
  AdminProduct,
  AdminProductFilter,
  AdminProductsResponse,
  AdminSyncLogsResponse,
  ProductSpec,
} from '../types/catalog';
import { ProductImage } from './ProductImage';

interface AdminProductManagerProps {
  sessionToken: string;
  onUnauthorized: () => void;
  onCatalogUpdated?: () => void;
}

const FILTER_TABS: Array<{ id: AdminProductFilter; label: string }> = [
  { id: 'all', label: 'همه کالاها' },
  { id: 'featured', label: 'پیشنهادهای ویژه' },
  { id: 'no_gallery', label: 'بدون گالری' },
  { id: 'no_seo', label: 'بدون توضیحات سئو' },
  { id: 'hidden', label: 'مخفی' },
];

function generateSlugFromTitle(title: string, fallbackId: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  if (cleaned) return cleaned;
  const idPart = fallbackId.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
  return idPart ? `product-${idPart}` : `product-${Date.now()}`;
}

/**
 * Compresses an uploaded image in the browser using Canvas to WebP
 * (max width 1200px, quality 0.82) before uploading to /upload-image.
 */
async function compressImageToWebP(file: File): Promise<{
  dataUrl: string;
  summary: string;
}> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('خواندن فایل تصویر ناموفق بود.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('فایل انتخاب‌شده یک تصویر معتبر نیست.'));
    el.src = rawDataUrl;
  });

  const maxWidth = 1200;
  let targetW = img.naturalWidth || 800;
  let targetH = img.naturalHeight || 800;

  if (targetW > maxWidth) {
    const ratio = maxWidth / targetW;
    targetW = maxWidth;
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, targetW);
  canvas.height = Math.max(1, targetH);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('مرورگر امکان پردازش تصویر روی بوم را ندارد.');
  }

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const webpDataUrl = canvas.toDataURL('image/webp', 0.82);
  if (!webpDataUrl.startsWith('data:image/webp')) {
    throw new Error('مرورگر شما خروجی WebP را پشتیبانی نمی‌کند. لطفاً از مرورگر به‌روز استفاده کنید.');
  }

  const approxBytes = Math.round((webpDataUrl.length - 'data:image/webp;base64,'.length) * 0.75);
  if (approxBytes > 2 * 1024 * 1024) {
    throw new Error('حجم تصویر پس از فشرده‌سازی WebP بیش از ۲ مگابایت است. تصویر کوچکتری انتخاب کنید.');
  }

  const approxKb = Math.max(1, Math.round(approxBytes / 1024));
  return {
    dataUrl: webpDataUrl,
    summary: `${canvas.width}×${canvas.height} · ${toPersianDigits(approxKb)} کیلوبایت (WebP)`,
  };
}

function getUniqueGalleryCount(product: AdminProduct): number {
  const set = new Set<string>();
  if (product.image_url.trim()) set.add(product.image_url.trim());
  for (const g of product.gallery_images) {
    if (g.trim()) set.add(g.trim());
  }
  return set.size;
}

const NOT_DIRECT_IMAGE_ERROR =
  'این لینک مستقیم فایل تصویر نیست؛ لطفاً عکس را ذخیره کرده و با دکمه آپلود اختصاصی (WebP) اضافه کنید.';

function validateDirectImageUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^(?:data|blob|javascript|mailto|tel):/i.test(trimmed)) {
    return NOT_DIRECT_IMAGE_ERROR;
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return /\s/.test(trimmed) ? NOT_DIRECT_IMAGE_ERROR : null;
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return NOT_DIRECT_IMAGE_ERROR;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return NOT_DIRECT_IMAGE_ERROR;
    }
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    if (!host || (!host.includes('.') && host !== 'localhost')) {
      return NOT_DIRECT_IMAGE_ERROR;
    }
    if (
      (host.includes('google.') && (pathLower.includes('/imgres') || pathLower.includes('/search'))) ||
      trimmed.toLowerCase().includes('google.com/imgres')
    ) {
      return NOT_DIRECT_IMAGE_ERROR;
    }
  } catch {
    return NOT_DIRECT_IMAGE_ERROR;
  }

  return null;
}

function GalleryPreviewThumbnail({ src, alt }: { src: string; alt: string }) {
  const resolved = getProductImageUrl(src);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [resolved]);

  if (broken) {
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 text-center p-2 w-full h-full bg-[var(--exo-danger-bg)] text-[var(--exo-danger-text)]">
        <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span className="text-[11px] font-bold leading-4">تصویر مسدود یا خراب است</span>
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setBroken(true)}
      className="h-full w-full object-contain"
    />
  );
}

export function AdminProductManager({
  sessionToken,
  onUnauthorized,
  onCatalogUpdated,
}: AdminProductManagerProps) {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [counts, setCounts] = useState<AdminProductsResponse['counts']>({
    all: 0,
    featured: 0,
    no_gallery: 0,
    no_seo: 0,
    hidden: 0,
  });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [activeFilter, setActiveFilter] = useState<AdminProductFilter>('all');

  // Sync status bar & manual Site 1 sync state
  const [syncLogsData, setSyncLogsData] = useState<AdminSyncLogsResponse | null>(null);
  const [syncLogsLoading, setSyncLogsLoading] = useState(true);
  const [syncingFromSource, setSyncingFromSource] = useState(false);
  const [showSyncHistory, setShowSyncHistory] = useState(false);

  // Single-row Digikala sync & quick flag toggle state
  const [fetchingIds, setFetchingIds] = useState<Record<string, boolean>>({});
  const [togglingFlags, setTogglingFlags] = useState<Record<string, boolean>>({});

  // Sequential queue for "تکمیل خودکار کالاهای بدون گالری"
  const [queueRunning, setQueueRunning] = useState(false);
  const [queueProgress, setQueueProgress] = useState<{
    current: number;
    total: number;
    currentName: string;
    succeeded: number;
    failed: number;
  }>({ current: 0, total: 0, currentName: '', succeeded: 0, failed: 0 });
  const stopQueueRef = useRef(false);

  // Product & SEO Editor Modal state
  const [editingProduct, setEditingProduct] = useState<AdminProduct | null>(null);
  const [editName, setEditName] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editWarranty, setEditWarranty] = useState('');
  const [editIsFeatured, setEditIsFeatured] = useState(false);
  const [editIsVisible, setEditIsVisible] = useState(true);
  const [editSeoTitle, setEditSeoTitle] = useState('');
  const [editSeoDescription, setEditSeoDescription] = useState('');
  const [editImageAlt, setEditImageAlt] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSpecs, setEditSpecs] = useState<ProductSpec[]>([]);
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editGallery, setEditGallery] = useState<string[]>([]);
  const [newImageUrlInput, setNewImageUrlInput] = useState('');
  const [urlInputError, setUrlInputError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadSummary, setUploadSummary] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editDigikalaInput, setEditDigikalaInput] = useState('');
  const [fetchingInModal, setFetchingInModal] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);

  const categorySuggestions = useMemo(() => {
    const set = new Set<string>(MEGA_MENU_CATEGORIES.map((c) => c.categoryFilter));
    for (const p of products) {
      if (p.category.trim()) set.add(p.category.trim());
    }
    return Array.from(set);
  }, [products]);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const res = await fetch('/api/admin/products', {
        headers: { 'X-Admin-Session': sessionToken },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error('خطا در دریافت لیست محصولات.');
      }
      const json = (await res.json()) as AdminProductsResponse;
      setProducts(json.items ?? []);
      setCounts(
        json.counts ?? {
          all: json.items?.length ?? 0,
          featured: json.items?.filter((p) => p.is_featured).length ?? 0,
          no_gallery: 0,
          no_seo: 0,
          hidden: 0,
        }
      );
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'خطا در ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, onUnauthorized]);

  const loadSyncLogs = useCallback(async () => {
    setSyncLogsLoading(true);
    try {
      const res = await fetch('/api/admin/sync-logs', {
        headers: { 'X-Admin-Session': sessionToken },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as AdminSyncLogsResponse;
        setSyncLogsData(json);
      }
    } catch {
      // keep existing sync log view on transient error
    } finally {
      setSyncLogsLoading(false);
    }
  }, [sessionToken, onUnauthorized]);

  useEffect(() => {
    loadProducts();
    loadSyncLogs();
  }, [loadProducts, loadSyncLogs]);

  const filteredProducts = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return products.filter((item) => {
      const galleryCount = getUniqueGalleryCount(item);
      const missingSeo =
        !item.seo_title.trim() || !item.seo_description.trim() || !item.description.trim();

      if (activeFilter === 'featured' && !item.is_featured) return false;
      if (activeFilter === 'no_gallery' && galleryCount > 1) return false;
      if (activeFilter === 'no_seo' && !missingSeo) return false;
      if (activeFilter === 'hidden' && item.is_visible) return false;

      if (q) {
        const hay = `${item.name} ${item.brand} ${item.category} ${item.slug} ${item.dkp_id ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, searchInput, activeFilter]);

  const eligibleForAutoGallery = useMemo(
    () => products.filter((p) => getUniqueGalleryCount(p) <= 1 && p.has_digikala_source),
    [products]
  );

  const applyUpdatedProductInList = useCallback((updated: AdminProduct) => {
    setProducts((prev) => {
      const next = prev.map((p) => (p.id === updated.id ? updated : p));
      setCounts({
        all: next.length,
        featured: next.filter((p) => p.is_featured).length,
        no_gallery: next.filter((p) => getUniqueGalleryCount(p) <= 1).length,
        no_seo: next.filter(
          (p) => !p.seo_title.trim() || !p.seo_description.trim() || !p.description.trim()
        ).length,
        hidden: next.filter((p) => !p.is_visible).length,
      });
      return next;
    });
  }, []);

  const handleManualSyncFromSource = async () => {
    if (syncingFromSource) return;
    setSyncingFromSource(true);
    setActionBanner(null);
    try {
      const res = await fetch('/api/admin/sync-from-source', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = (await res.json()) as {
        ok?: boolean;
        sourceCount?: number;
        upsertedCount?: number;
        deletedCount?: number;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setActionBanner({
          type: 'error',
          message: json.error || 'خطا در همگام‌سازی فوری با سایت اول.',
        });
        await loadSyncLogs();
        return;
      }

      await Promise.all([loadProducts(), loadSyncLogs()]);
      onCatalogUpdated?.();
      setActionBanner({
        type: 'success',
        message: `همگام‌سازی از سایت اول با موفقیت انجام شد: ${toPersianDigits(json.upsertedCount ?? 0)} کالا به‌روزرسانی و ${toPersianDigits(json.deletedCount ?? 0)} کالا حذف شد.`,
      });
    } catch {
      setActionBanner({
        type: 'error',
        message: 'خطا در ارتباط با سرور هنگام همگام‌سازی از سایت اول.',
      });
    } finally {
      setSyncingFromSource(false);
    }
  };

  const handleToggleProductFlag = async (
    product: AdminProduct,
    field: 'is_featured' | 'is_visible'
  ) => {
    const key = `${product.id}:${field}`;
    if (togglingFlags[key]) return;
    setTogglingFlags((prev) => ({ ...prev, [key]: true }));
    setActionBanner(null);

    try {
      const nextVal = field === 'is_featured' ? !product.is_featured : !product.is_visible;
      const res = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}/flags`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({ [field]: nextVal }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const json = (await res.json()) as { item?: AdminProduct; error?: string };
      if (!res.ok || !json.item) {
        setActionBanner({
          type: 'error',
          message: json.error || `خطا در تغییر وضعیت «${product.name}».`,
        });
        return;
      }

      applyUpdatedProductInList(json.item);
      onCatalogUpdated?.();
    } catch {
      setActionBanner({
        type: 'error',
        message: `خطا در ارتباط با سرور هنگام تغییر وضعیت «${product.name}».`,
      });
    } finally {
      setTogglingFlags((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleFetchSingleDigikala = async (product: AdminProduct) => {
    setActionBanner(null);
    setFetchingIds((prev) => ({ ...prev, [product.id]: true }));
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}/fetch-digikala`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = (await res.json()) as {
        item?: AdminProduct;
        addedImagesCount?: number;
        specsCount?: number;
        error?: string;
      };
      if (!res.ok || !json.item) {
        setActionBanner({
          type: 'error',
          message: json.error || `خطا در دریافت اطلاعات دیجیکالا برای «${product.name}»`,
        });
        return;
      }
      applyUpdatedProductInList(json.item);
      setActionBanner({
        type: 'success',
        message: `اطلاعات «${json.item.name}» از دیجیکالا تکمیل شد (${toPersianDigits(json.addedImagesCount ?? 0)} تصویر، ${toPersianDigits(json.specsCount ?? 0)} ویژگی فنی).`,
      });
      onCatalogUpdated?.();
    } catch {
      setActionBanner({
        type: 'error',
        message: `خطا در ارتباط با سرور هنگام دریافت «${product.name}».`,
      });
    } finally {
      setFetchingIds((prev) => ({ ...prev, [product.id]: false }));
    }
  };

  const handleRunAutoGalleryQueue = async () => {
    if (queueRunning) return;
    const queue = [...eligibleForAutoGallery];
    if (queue.length === 0) {
      setActionBanner({
        type: 'error',
        message: 'هیچ کالای بدون گالری با شناسه معتبر دیجیکالا (dkp-) برای تکمیل خودکار یافت نشد.',
      });
      return;
    }

    stopQueueRef.current = false;
    setQueueRunning(true);
    setActionBanner(null);
    setQueueProgress({
      current: 0,
      total: queue.length,
      currentName: queue[0].name,
      succeeded: 0,
      failed: 0,
    });

    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < queue.length; i++) {
      if (stopQueueRef.current) break;
      const target = queue[i];
      setQueueProgress({
        current: i + 1,
        total: queue.length,
        currentName: target.name,
        succeeded,
        failed,
      });

      try {
        const res = await fetch(
          `/api/admin/products/${encodeURIComponent(target.id)}/fetch-digikala`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Admin-Session': sessionToken,
            },
            body: JSON.stringify({}),
          }
        );
        if (res.status === 401) {
          onUnauthorized();
          setQueueRunning(false);
          return;
        }
        const json = (await res.json()) as { item?: AdminProduct };
        if (res.ok && json.item) {
          succeeded += 1;
          applyUpdatedProductInList(json.item);
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }

      setQueueProgress({
        current: i + 1,
        total: queue.length,
        currentName: target.name,
        succeeded,
        failed,
      });
    }

    const wasStopped = stopQueueRef.current;
    setQueueRunning(false);
    onCatalogUpdated?.();
    setActionBanner({
      type: failed > 0 && succeeded === 0 ? 'error' : 'success',
      message: wasStopped
        ? `عملیات تکمیل خودکار متوقف شد (${toPersianDigits(succeeded)} موفق، ${toPersianDigits(failed)} ناموفق).`
        : `تکمیل خودکار گالری پایان یافت: ${toPersianDigits(succeeded)} کالا با موفقیت بروزرسانی شد${failed > 0 ? ` و ${toPersianDigits(failed)} کالا با خطا مواجه شد` : ''}.`,
    });
  };

  const openEditor = (product: AdminProduct) => {
    setEditingProduct(product);
    setEditName(product.name);
    setEditSlug(product.slug);
    setEditBrand(product.brand);
    setEditCategory(product.category);
    setEditWarranty(product.warranty);
    setEditIsFeatured(product.is_featured);
    setEditIsVisible(product.is_visible);
    setEditSeoTitle(product.seo_title);
    setEditSeoDescription(product.seo_description);
    setEditImageAlt(product.image_alt);
    setEditDescription(product.description);
    setEditSpecs(product.specs.map((s) => ({ ...s })));

    // Build deduplicated ordered gallery starting with primary image if present
    const combined: string[] = [];
    const seen = new Set<string>();
    const pushUrl = (u: string) => {
      const trimmed = u.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        combined.push(trimmed);
      }
    };
    if (product.image_url) pushUrl(product.image_url);
    for (const g of product.gallery_images) pushUrl(g);

    setEditImageUrl(product.image_url || combined[0] || '');
    setEditGallery(combined);
    setEditDigikalaInput(product.dkp_id ? `dkp-${product.dkp_id}` : '');
    setFetchingInModal(false);
    setNewImageUrlInput('');
    setUrlInputError(null);
    setUploadSummary('');
    setEditError(null);
    setEditSuccess(null);
  };

  const closeEditor = () => {
    setEditingProduct(null);
    setEditDigikalaInput('');
    setFetchingInModal(false);
    setUrlInputError(null);
    setEditError(null);
    setEditSuccess(null);
  };

  const handleFetchDigikalaInModal = async () => {
    if (!editingProduct || fetchingInModal) return;
    const trimmedInput = editDigikalaInput.trim();
    if (!trimmedInput && !editingProduct.has_digikala_source) {
      setEditError('لطفاً لینک یا شناسه دیجی‌کالا (مثال: dkp-123456) را وارد کنید.');
      return;
    }

    setEditError(null);
    setEditSuccess(null);
    setFetchingInModal(true);

    try {
      const res = await fetch(
        `/api/admin/products/${encodeURIComponent(editingProduct.id)}/fetch-digikala`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Admin-Session': sessionToken,
          },
          body: JSON.stringify(trimmedInput ? { digikalaInput: trimmedInput } : {}),
        }
      );

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const json = (await res.json()) as {
        item?: AdminProduct;
        addedImagesCount?: number;
        specsCount?: number;
        error?: string;
      };

      if (!res.ok || !json.item) {
        setEditError(json.error || 'خطا در دریافت اطلاعات از دیجیکالا.');
        return;
      }

      const updated = json.item;
      const combined: string[] = [];
      const seen = new Set<string>();
      const pushUrl = (u: string) => {
        const t = u.trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          combined.push(t);
        }
      };
      if (updated.image_url) pushUrl(updated.image_url);
      for (const g of updated.gallery_images) pushUrl(g);

      setEditImageUrl(updated.image_url || combined[0] || '');
      setEditGallery(combined);
      setEditBrand(updated.brand);
      setEditSpecs(updated.specs.map((s) => ({ ...s })));
      setEditDescription(updated.description);
      setEditingProduct(updated);
      if (updated.dkp_id) {
        setEditDigikalaInput(`dkp-${updated.dkp_id}`);
      }
      applyUpdatedProductInList(updated);
      onCatalogUpdated?.();
      setEditSuccess(
        `اطلاعات از دیجیکالا دریافت شد (${toPersianDigits(json.addedImagesCount ?? 0)} تصویر، ${toPersianDigits(json.specsCount ?? 0)} ویژگی فنی).`
      );
    } catch {
      setEditError('خطا در برقراری ارتباط با سرور هنگام دریافت از دیجیکالا.');
    } finally {
      setFetchingInModal(false);
    }
  };

  const handleUploadCustomImage = async (file: File | null | undefined) => {
    if (!file || !editingProduct) return;
    setEditError(null);
    setUploadSummary('');
    setUploadingImage(true);
    try {
      const { dataUrl, summary } = await compressImageToWebP(file);
      const res = await fetch(
        `/api/admin/products/${encodeURIComponent(editingProduct.id)}/upload-image`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Admin-Session': sessionToken,
          },
          body: JSON.stringify({
            dataUrl,
            mimeType: 'image/webp',
            altText: editImageAlt.trim() || editName.trim(),
            setAsPrimary: !editImageUrl.trim(),
          }),
        }
      );
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = (await res.json()) as {
        image?: { url: string };
        image_url?: string;
        gallery_images?: string[];
        error?: string;
      };
      if (!res.ok || !json.image?.url) {
        setEditError(json.error || 'خطا در آپلود تصویر.');
        return;
      }

      const uploadedUrl = json.image.url;
      setEditGallery((prev) => (prev.includes(uploadedUrl) ? prev : [...prev, uploadedUrl]));
      if (!editImageUrl.trim()) {
        setEditImageUrl(uploadedUrl);
      }
      setUploadSummary(`آپلود موفق: ${summary}`);
      await loadProducts();
      onCatalogUpdated?.();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'خطا در فشرده‌سازی یا آپلود تصویر.');
    } finally {
      setUploadingImage(false);
      if (imageUploadInputRef.current) {
        imageUploadInputRef.current.value = '';
      }
    }
  };

  const handleAddUrlToGallery = () => {
    const trimmed = newImageUrlInput.trim();
    if (!trimmed) {
      setUrlInputError(NOT_DIRECT_IMAGE_ERROR);
      return;
    }
    const validationError = validateDirectImageUrl(trimmed);
    if (validationError) {
      setUrlInputError(validationError);
      return;
    }
    setUrlInputError(null);
    setEditError(null);
    setEditGallery((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    if (!editImageUrl.trim()) {
      setEditImageUrl(trimmed);
    }
    setNewImageUrlInput('');
  };

  const handleRemoveGalleryImage = (urlToRemove: string) => {
    const nextGallery = editGallery.filter((u) => u !== urlToRemove);
    setEditGallery(nextGallery);
    if (editImageUrl === urlToRemove) {
      setEditImageUrl(nextGallery[0] ?? '');
    }
  };

  const handleMoveGalleryImage = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= editGallery.length) return;
    const copy = [...editGallery];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setEditGallery(copy);
  };

  const handleAddSpecRow = () => {
    setEditSpecs((prev) => [...prev, { group: '', label: '', value: '' }]);
  };

  const handleUpdateSpecRow = (index: number, field: keyof ProductSpec, value: string) => {
    setEditSpecs((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const handleRemoveSpecRow = (index: number) => {
    setEditSpecs((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveProductEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    setEditError(null);
    setEditSuccess(null);

    if (!editName.trim()) {
      setEditError('نام کالا نمی‌تواند خالی باشد.');
      return;
    }
    if (!editSlug.trim()) {
      setEditError('اسلاگ (نشانی یکتا) الزامی است.');
      return;
    }

    setSavingEdit(true);
    try {
      const cleanSpecs = editSpecs
        .map((s) => ({
          label: s.label.trim(),
          value: s.value.trim(),
          ...(s.group?.trim() ? { group: s.group.trim() } : {}),
        }))
        .filter((s) => s.label && s.value);

      const res = await fetch(`/api/admin/products/${encodeURIComponent(editingProduct.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': sessionToken,
        },
        body: JSON.stringify({
          name: editName.trim(),
          slug: editSlug.trim(),
          brand: editBrand.trim(),
          category: editCategory.trim() || editingProduct.category,
          warranty: editWarranty.trim(),
          is_featured: editIsFeatured,
          is_visible: editIsVisible,
          seo_title: editSeoTitle.trim(),
          seo_description: editSeoDescription.trim(),
          image_alt: editImageAlt.trim(),
          description: editDescription.trim(),
          specs: cleanSpecs,
          image_url: editImageUrl.trim(),
          gallery_images: editGallery,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const json = (await res.json()) as { item?: AdminProduct; error?: string };
      if (!res.ok || !json.item) {
        setEditError(json.error || 'خطا در ذخیره تغییرات محصول.');
        return;
      }

      applyUpdatedProductInList(json.item);
      setEditingProduct(json.item);
      setEditSuccess('تغییرات محصول و سئو با موفقیت ذخیره شد.');
      onCatalogUpdated?.();
    } catch {
      setEditError('خطا در برقراری ارتباط با سرور هنگام ذخیره‌سازی.');
    } finally {
      setSavingEdit(false);
    }
  };

  const seoTitleLength = editSeoTitle.trim().length;
  const seoDescLength = editSeoDescription.trim().length;

  const lastSync = syncLogsData?.lastSync ?? null;
  const recentLogs = syncLogsData?.logs ?? [];

  return (
    <div className="space-y-5">
      {/* Site 1 Sync Status Bar */}
      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              {syncLogsLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--exo-text-muted)]" aria-hidden="true" />
              ) : lastSync?.status === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
              ) : lastSync?.status === 'error' ? (
                <XCircle className="w-4 h-4 text-[var(--exo-danger-text)] shrink-0" aria-hidden="true" />
              ) : (
                <History className="w-4 h-4 text-[var(--exo-text-muted)] shrink-0" aria-hidden="true" />
              )}
              <span className="font-bold text-[var(--exo-text-primary)]">
                وضعیت همگام‌سازی با سایت اول:
              </span>
              <span
                className={
                  lastSync?.status === 'success'
                    ? 'font-semibold text-[var(--exo-accent-text)]'
                    : lastSync?.status === 'error'
                      ? 'font-semibold text-[var(--exo-danger-text)]'
                      : 'text-[var(--exo-text-muted)]'
                }
              >
                {syncLogsLoading
                  ? 'در حال بررسی...'
                  : lastSync?.status === 'success'
                    ? 'موفق'
                    : lastSync?.status === 'error'
                      ? 'ناموفق'
                      : 'ثبت نشده'}
              </span>
            </div>

            <span className="hidden sm:inline text-[var(--exo-border)]" aria-hidden="true">
              |
            </span>

            <div className="text-[var(--exo-text-muted)] tabular-nums">
              <span>آخرین سینک موفق: </span>
              <span className="font-medium text-[var(--exo-text-body)]">
                {formatSyncTimestamp(syncLogsData?.lastSuccessfulSyncAt ?? null)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSyncHistory((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-text-primary)] transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-[var(--exo-text-muted)]" aria-hidden="true" />
              <span>تاریخچه ({toPersianDigits(recentLogs.length)})</span>
              {showSyncHistory ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleManualSyncFromSource}
              disabled={syncingFromSource || queueRunning}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] dark:bg-[var(--exo-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingFromSource ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {syncingFromSource ? 'در حال همگام‌سازی...' : 'همگام‌سازی فوری از سایت اول'}
              </span>
            </button>
          </div>
        </div>

        {showSyncHistory && (
          <div className="pt-3 border-t border-[var(--exo-divider)] space-y-2">
            <div className="text-[11px] font-bold text-[var(--exo-text-muted)]">
              خلاصه ۵ لاگ اخیر همگام‌سازی
            </div>
            {recentLogs.length === 0 ? (
              <div className="rounded-xl bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-xs text-[var(--exo-text-muted)]">
                هنوز گزارشی در جدول لاگ همگام‌سازی ثبت نشده است.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--exo-border)]">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[var(--exo-surface-2)] text-[var(--exo-text-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">زمان</th>
                      <th className="px-3 py-2 font-semibold">وضعیت</th>
                      <th className="px-3 py-2 font-semibold">دریافتی</th>
                      <th className="px-3 py-2 font-semibold">بروزرسانی</th>
                      <th className="px-3 py-2 font-semibold">حذف</th>
                      <th className="px-3 py-2 font-semibold">توضیح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--exo-divider)] tabular-nums">
                    {recentLogs.map((log) => (
                      <tr key={log.id} className="bg-[var(--exo-surface)]">
                        <td className="px-3 py-2 text-[var(--exo-text-body)] whitespace-nowrap">
                          {formatSyncTimestamp(log.synced_at)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={
                              log.status === 'success'
                                ? 'font-semibold text-[var(--exo-accent-text)]'
                                : 'font-semibold text-[var(--exo-danger-text)]'
                            }
                          >
                            {log.status === 'success' ? 'موفق' : 'خطا'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[var(--exo-text-primary)]">
                          {toPersianDigits(log.source_count)}
                        </td>
                        <td className="px-3 py-2 text-[var(--exo-text-primary)]">
                          {toPersianDigits(log.upserted_count)}
                        </td>
                        <td className="px-3 py-2 text-[var(--exo-text-primary)]">
                          {toPersianDigits(log.deleted_count)}
                        </td>
                        <td dir="ltr" className="px-3 py-2 text-[11px] text-[var(--exo-text-muted)] truncate max-w-[220px]">
                          {log.message || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Top Toolbar: Filters, Search & Auto-Enrich Action */}
      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--exo-surface-2)]">
            {FILTER_TABS.map((tab) => {
              const countVal = counts[tab.id];
              const isActiveTab = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActiveTab
                      ? 'bg-[var(--exo-surface)] text-[var(--exo-text-primary)] shadow-sm'
                      : 'text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="mr-1.5 text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                    ({toPersianDigits(countVal)})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search
                className="w-4 h-4 text-[var(--exo-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="جستجوی نام، برند یا اسلاگ..."
                className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] pr-9 pl-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
              />
            </div>

            {queueRunning ? (
              <button
                type="button"
                onClick={() => {
                  stopQueueRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>توقف تکمیل خودکار</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunAutoGalleryQueue}
                disabled={eligibleForAutoGallery.length === 0 || loading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--exo-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>
                  تکمیل خودکار کالاهای بدون گالری ({toPersianDigits(eligibleForAutoGallery.length)})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Sequential Browser Queue Live Progress */}
        {queueRunning && (
          <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[var(--exo-text-primary)] min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  در حال دریافت اطلاعات: {queueProgress.currentName}
                </span>
              </div>
              <div className="text-[var(--exo-accent-text)] font-bold tabular-nums shrink-0">
                {toPersianDigits(queueProgress.current)} / {toPersianDigits(queueProgress.total)}
              </div>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--exo-surface)] overflow-hidden">
              <div
                className="h-full bg-[var(--exo-accent)] transition-all duration-200"
                style={{
                  width: `${
                    queueProgress.total > 0
                      ? Math.round((queueProgress.current / queueProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <div className="text-[11px] text-[var(--exo-accent-text)] tabular-nums">
              موفق: {toPersianDigits(queueProgress.succeeded)} · ناموفق: {toPersianDigits(queueProgress.failed)}
            </div>
          </div>
        )}

        {actionBanner && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 ${
              actionBanner.type === 'success'
                ? 'border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)]'
                : 'border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] text-[var(--exo-danger-text)]'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionBanner.type === 'success' ? (
                <Check className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 text-[var(--exo-danger-text)] shrink-0" aria-hidden="true" />
              )}
              <span>{actionBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="بستن پیام"
              className="text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>

      {/* Product List */}
      <section className="rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-3">
          <h2 className="text-sm font-bold text-[var(--exo-text-primary)]">
            فهرست محصولات فروشگاه ({toPersianDigits(filteredProducts.length)})
          </h2>
          <span className="text-[11px] text-[var(--exo-text-muted)]">
            قیمت و موجودی به‌صورت خودکار از سایت اول همگام‌سازی می‌شوند
          </span>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-20 rounded-xl bg-[var(--exo-surface-2)] animate-pulse" />
            ))}
          </div>
        ) : listError ? (
          <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] p-4 text-xs text-[var(--exo-danger-text)] flex items-center justify-between">
            <span>{listError}</span>
            <button
              type="button"
              onClick={loadProducts}
              className="rounded-lg bg-[var(--exo-surface)] border border-[var(--exo-danger-border)] px-3 py-1.5 font-semibold hover:opacity-90 cursor-pointer"
            >
              تلاش مجدد
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-8 text-center text-xs text-[var(--exo-text-muted)]">
            محصولی مطابق فیلتر یا جستجوی فعلی یافت نشد.
          </div>
        ) : (
          <div className="divide-y divide-[var(--exo-divider)]">
            {filteredProducts.map((product) => {
              const galleryCount = getUniqueGalleryCount(product);
              const hasDesc = Boolean(product.description.trim());
              const hasSeo = Boolean(product.seo_title.trim() && product.seo_description.trim());
              const isFetchingRow = Boolean(fetchingIds[product.id]);

              return (
                <div
                  key={product.id}
                  className={`py-3.5 first:pt-1 last:pb-1 flex flex-col md:flex-row md:items-center gap-3.5 ${
                    !product.is_visible ? 'opacity-75' : ''
                  }`}
                >
                  {/* Thumbnail + Basic Info */}
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="h-14 w-14 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-image-bg)] p-1 shrink-0 overflow-hidden flex items-center justify-center">
                      <ProductImage
                        src={getProductImageUrl(product.image_url)}
                        alt={product.image_alt || product.name}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--exo-text-muted)]">
                        <span className="font-semibold text-[var(--exo-text-body)]">
                          {product.brand || 'بدون برند'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{product.category}</span>
                        {product.dkp_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="font-mono text-[var(--exo-text-muted)]">
                              dkp-{product.dkp_id}
                            </span>
                          </>
                        )}
                        {!product.is_visible && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-[var(--exo-amber-text)] font-semibold">
                              <EyeOff className="w-3 h-3" aria-hidden="true" />
                              مخفی در ویترین
                            </span>
                          </>
                        )}
                      </div>

                      <div dir="auto" className="text-xs sm:text-sm font-bold text-[var(--exo-text-primary)] truncate">
                        {product.name}
                      </div>

                      {/* Numeric / Status Indicators (Zero-Pill Unboxed Text) */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--exo-text-muted)] tabular-nums">
                        <span
                          className={
                            galleryCount <= 1
                              ? 'text-[var(--exo-amber-text)] font-medium'
                              : 'text-[var(--exo-accent-text)] font-medium'
                          }
                        >
                          گالری: {toPersianDigits(galleryCount)} تصویر
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            hasDesc ? 'text-[var(--exo-accent-text)]' : 'text-[var(--exo-text-muted)]'
                          }
                        >
                          توضیحات: {hasDesc ? 'دارد' : 'ندارد'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            product.specs.length > 0
                              ? 'text-[var(--exo-accent-text)]'
                              : 'text-[var(--exo-text-muted)]'
                          }
                        >
                          مشخصات: {toPersianDigits(product.specs.length)} مورد
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            hasSeo ? 'text-[var(--exo-accent-text)]' : 'text-[var(--exo-amber-text)]'
                          }
                        >
                          سئو: {hasSeo ? 'تکمیل' : 'ناقص'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatToman(product.price_toman)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
                    <button
                      type="button"
                      disabled={Boolean(togglingFlags[`${product.id}:is_featured`]) || queueRunning}
                      onClick={() => handleToggleProductFlag(product, 'is_featured')}
                      aria-label={
                        product.is_featured
                          ? `حذف ${product.name} از پیشنهادهای ویژه`
                          : `افزودن ${product.name} به پیشنهادهای ویژه`
                      }
                      title={
                        product.is_featured
                          ? 'در پیشنهادهای ویژه است (کلیک برای برداشتن)'
                          : 'افزودن به پیشنهادهای ویژه'
                      }
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        product.is_featured
                          ? 'border-amber-400/70 bg-amber-500/15 text-amber-500 dark:text-amber-300'
                          : 'border-[var(--exo-border)] bg-[var(--exo-surface-2)] text-[var(--exo-text-muted)] hover:border-amber-400/60 hover:text-amber-500'
                      }`}
                    >
                      {togglingFlags[`${product.id}:is_featured`] ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Star
                          className={`w-4 h-4 ${product.is_featured ? 'fill-current' : ''}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(togglingFlags[`${product.id}:is_visible`]) || queueRunning}
                      onClick={() => handleToggleProductFlag(product, 'is_visible')}
                      aria-label={
                        product.is_visible
                          ? `مخفی کردن ${product.name} در ویترین`
                          : `نمایش ${product.name} در ویترین`
                      }
                      title={
                        product.is_visible
                          ? 'قابل مشاهده در ویترین (کلیک برای مخفی کردن)'
                          : 'مخفی در ویترین (کلیک برای نمایش)'
                      }
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        product.is_visible
                          ? 'border-[var(--exo-border)] bg-[var(--exo-surface-2)] text-[var(--exo-accent-text)] hover:border-[var(--exo-accent)]'
                          : 'border-amber-500/40 bg-amber-500/10 text-[var(--exo-amber-text)] hover:border-[var(--exo-accent)]'
                      }`}
                    >
                      {togglingFlags[`${product.id}:is_visible`] ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : product.is_visible ? (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={!product.has_digikala_source || isFetchingRow || queueRunning}
                      onClick={() => handleFetchSingleDigikala(product)}
                      title={
                        product.has_digikala_source
                          ? 'دریافت گالری، برند، مشخصات و توضیحات از دیجیکالا'
                          : 'شناسه dkp در نشانی منبع این کالا ثبت نشده است'
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:bg-[var(--exo-surface)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isFetchingRow ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--exo-accent)]" aria-hidden="true" />
                      ) : (
                        <DownloadCloud className="w-3.5 h-3.5 text-[var(--exo-accent)]" aria-hidden="true" />
                      )}
                      <span>{isFetchingRow ? 'در حال دریافت...' : 'دریافت از دیجیکالا'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditor(product)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] dark:bg-[var(--exo-surface-2)] border border-transparent dark:border-[var(--exo-border)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>ویرایش و سئو</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Full Product, Gallery & SEO Editor Modal */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-start justify-center overflow-y-auto p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-editor-modal-title"
        >
          <div className="w-full max-w-4xl rounded-2xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-2xl my-4 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--exo-border)] px-5 py-4 bg-[var(--exo-surface-2)]">
              <div className="min-w-0">
                <h2
                  id="product-editor-modal-title"
                  className="text-sm sm:text-base font-extrabold text-[var(--exo-text-primary)] truncate"
                >
                  ویرایش محصول، گالری و سئو
                </h2>
                <p className="text-[11px] text-[var(--exo-text-muted)] truncate mt-0.5">
                  {editingProduct.name}
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                aria-label="بستن پنجره ویرایش"
                className="rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] p-1.5 text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProductEdit} className="p-5 sm:p-6 space-y-6">
              {/* Digikala Link / ID Enrichment */}
              <section className="space-y-2 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-4">
                <label
                  htmlFor="edit-digikala-input"
                  className="block text-xs font-semibold text-[var(--exo-text-body)]"
                >
                  لینک یا شناسه دیجی‌کالا (مثال: dkp-123456)
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="relative flex-1">
                    <Link2
                      className="w-4 h-4 text-[var(--exo-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="edit-digikala-input"
                      type="text"
                      dir="ltr"
                      value={editDigikalaInput}
                      onChange={(e) => setEditDigikalaInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleFetchDigikalaInModal();
                        }
                      }}
                      placeholder="https://www.digikala.com/product/dkp-123456/ یا dkp-123456"
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] pr-9 pl-3 py-2 text-xs text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={fetchingInModal || savingEdit}
                    onClick={handleFetchDigikalaInModal}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {fetchingInModal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--exo-accent)]" aria-hidden="true" />
                    ) : (
                      <DownloadCloud className="w-3.5 h-3.5 text-[var(--exo-accent)]" aria-hidden="true" />
                    )}
                    <span>{fetchingInModal ? 'در حال دریافت...' : 'دریافت از دیجیکالا'}</span>
                  </button>
                </div>
              </section>

              {/* Section 1: Basic Info & Visibility */}
              <section className="space-y-4">
                <h3 className="text-xs font-bold text-[var(--exo-text-primary)] border-b border-[var(--exo-divider)] pb-2">
                  ۱. اطلاعات پایه و وضعیت نمایش
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="edit-prod-name"
                      className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                    >
                      نام کالا
                    </label>
                    <input
                      id="edit-prod-name"
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="edit-prod-slug"
                        className="block text-xs font-semibold text-[var(--exo-text-body)]"
                      >
                        اسلاگ یکتا (نشانی صفحه محصول)
                      </label>
                      <button
                        type="button"
                        onClick={() => setEditSlug(generateSlugFromTitle(editName, editingProduct.id))}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--exo-accent-text)] hover:opacity-80 cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>ساخت خودکار از عنوان</span>
                      </button>
                    </div>
                    <input
                      id="edit-prod-slug"
                      type="text"
                      dir="ltr"
                      value={editSlug}
                      onChange={(e) => setEditSlug(e.target.value)}
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm font-mono text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-prod-brand"
                      className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                    >
                      برند
                    </label>
                    <input
                      id="edit-prod-brand"
                      type="text"
                      value={editBrand}
                      onChange={(e) => setEditBrand(e.target.value)}
                      placeholder="مثلاً ASUS یا MSI"
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-prod-category"
                      className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                    >
                      دسته‌بندی
                    </label>
                    <select
                      id="edit-prod-category"
                      value={categorySuggestions.includes(editCategory) ? editCategory : '__custom'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom') {
                          setEditCategory(e.target.value);
                        }
                      }}
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                    >
                      {categorySuggestions.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      {!categorySuggestions.includes(editCategory) && (
                        <option value="__custom">{editCategory}</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-prod-warranty"
                      className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                    >
                      گارانتی
                    </label>
                    <input
                      id="edit-prod-warranty"
                      type="text"
                      value={editWarranty}
                      onChange={(e) => setEditWarranty(e.target.value)}
                      placeholder="مثلاً ۳۶ ماه گارانتی الماس"
                      className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-5 pt-4 sm:pt-6">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--exo-text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsVisible}
                        onChange={(e) => setEditIsVisible(e.target.checked)}
                        className="h-4 w-4 rounded border-[var(--exo-border)] accent-[var(--exo-accent)]"
                      />
                      <span className="inline-flex items-center gap-1">
                        {editIsVisible ? (
                          <Eye className="w-3.5 h-3.5 text-[var(--exo-accent)]" aria-hidden="true" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-[var(--exo-text-muted)]" aria-hidden="true" />
                        )}
                        نمایش در فروشگاه
                      </span>
                    </label>

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--exo-text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsFeatured}
                        onChange={(e) => setEditIsFeatured(e.target.checked)}
                        className="h-4 w-4 rounded border-[var(--exo-border)] accent-[var(--exo-accent)]"
                      />
                      <span className="inline-flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                        محصول ویژه
                      </span>
                    </label>
                  </div>
                </div>
              </section>

              {/* Section 2: SEO Optimization */}
              <section className="space-y-4 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-4">
                <h3 className="text-xs font-bold text-[var(--exo-text-primary)]">
                  ۲. تنظیمات سئو و موتورهای جستجو (گوگل)
                </h3>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="edit-seo-title" className="text-xs font-semibold text-[var(--exo-text-body)]">
                      عنوان سئو (SEO Title)
                    </label>
                    <span
                      className={`text-[11px] tabular-nums font-medium ${
                        seoTitleLength === 0
                          ? 'text-[var(--exo-text-muted)]'
                          : seoTitleLength <= 60
                            ? 'text-[var(--exo-accent-text)]'
                            : 'text-[var(--exo-amber-text)]'
                      }`}
                    >
                      {toPersianDigits(seoTitleLength)} / ۶۰ کاراکتر پیشنهادی
                    </span>
                  </div>
                  <input
                    id="edit-seo-title"
                    type="text"
                    value={editSeoTitle}
                    onChange={(e) => setEditSeoTitle(e.target.value)}
                    placeholder="خرید و قیمت ..."
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="edit-seo-desc" className="text-xs font-semibold text-[var(--exo-text-body)]">
                      توضیحات متا سئو (SEO Meta Description)
                    </label>
                    <span
                      className={`text-[11px] tabular-nums font-medium ${
                        seoDescLength === 0
                          ? 'text-[var(--exo-text-muted)]'
                          : seoDescLength <= 155
                            ? 'text-[var(--exo-accent-text)]'
                            : 'text-[var(--exo-amber-text)]'
                      }`}
                    >
                      {toPersianDigits(seoDescLength)} / ۱۵۵ کاراکتر پیشنهادی
                    </span>
                  </div>
                  <textarea
                    id="edit-seo-desc"
                    rows={2}
                    value={editSeoDescription}
                    onChange={(e) => setEditSeoDescription(e.target.value)}
                    placeholder="خلاصه جذاب و دقیق برای نمایش در نتایج جستجوی گوگل..."
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-image-alt"
                    className="block text-xs font-semibold text-[var(--exo-text-body)] mb-1"
                  >
                    متن جایگزین تصویر برای گوگل (Image Alt)
                  </label>
                  <input
                    id="edit-image-alt"
                    type="text"
                    value={editImageAlt}
                    onChange={(e) => setEditImageAlt(e.target.value)}
                    placeholder="توضیح کوتاه تصویر محصول برای سئو و دسترسی‌پذیری"
                    className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] focus:border-[var(--exo-accent)] focus:outline-none"
                  />
                </div>
              </section>

              {/* Section 3: Gallery Manager & WebP Upload */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--exo-divider)] pb-2">
                  <h3 className="text-xs font-bold text-[var(--exo-text-primary)]">
                    ۳. مدیریت گالری تصاویر ({toPersianDigits(editGallery.length)} تصویر)
                  </h3>
                  <div className="flex items-center gap-2">
                    <input
                      ref={imageUploadInputRef}
                      id="product-custom-image-upload"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/avif"
                      onChange={(e) => handleUploadCustomImage(e.target.files?.[0])}
                      className="sr-only"
                    />
                    <label
                      htmlFor="product-custom-image-upload"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--exo-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
                    >
                      {uploadingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{uploadingImage ? 'در حال فشرده‌سازی WebP...' : 'آپلود عکس اختصاصی (WebP)'}</span>
                    </label>
                  </div>
                </div>

                {uploadSummary && (
                  <div className="rounded-lg border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-3 py-1.5 text-[11px] text-[var(--exo-accent-text)]">
                    {uploadSummary}
                  </div>
                )}

                {editGallery.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--exo-border)] bg-[var(--exo-surface-2)] p-6 text-center text-xs text-[var(--exo-text-muted)]">
                    <ImagePlus className="w-6 h-6 text-[var(--exo-text-muted)] mx-auto mb-1.5" aria-hidden="true" />
                    هنوز تصویری برای این محصول ثبت نشده است. تصویر اختصاصی آپلود کنید یا نشانی عکس اضافه نمایید.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {editGallery.map((imgUrl, idx) => {
                      const isPrimary = editImageUrl === imgUrl;
                      return (
                        <div
                          key={`${imgUrl}-${idx}`}
                          className={`rounded-xl border p-2 space-y-2 bg-[var(--exo-surface)] ${
                            isPrimary
                              ? 'border-[var(--exo-accent)] ring-1 ring-[var(--exo-accent)]'
                              : 'border-[var(--exo-border)]'
                          }`}
                        >
                          <div className="aspect-square w-full rounded-lg bg-[var(--exo-image-bg)] overflow-hidden flex items-center justify-center p-1.5">
                            <GalleryPreviewThumbnail
                              src={imgUrl}
                              alt={editImageAlt || editName || 'تصویر محصول'}
                            />
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            {isPrimary ? (
                              <span className="text-[11px] font-bold text-[var(--exo-accent-text)]">
                                عکس اصلی
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setEditImageUrl(imgUrl)}
                                className="text-[11px] font-medium text-[var(--exo-text-body)] hover:text-[var(--exo-accent-text)] cursor-pointer"
                              >
                                انتخاب اصلی
                              </button>
                            )}

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveGalleryImage(idx, -1)}
                                aria-label="انتقال به راست"
                                className="rounded border border-[var(--exo-border)] p-1 text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <ArrowRight className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === editGallery.length - 1}
                                onClick={() => handleMoveGalleryImage(idx, 1)}
                                aria-label="انتقال به چپ"
                                className="rounded border border-[var(--exo-border)] p-1 text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <ArrowLeft className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveGalleryImage(imgUrl)}
                                aria-label="حذف تصویر از گالری"
                                title="حذف تصویر"
                                className="rounded border border-[var(--exo-border)] p-1 text-[var(--exo-text-muted)] hover:border-[var(--exo-danger-border)] hover:bg-[var(--exo-danger-bg)] hover:text-[var(--exo-danger-text)] cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add image via URL */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Link2
                        className="w-4 h-4 text-[var(--exo-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={newImageUrlInput}
                        onChange={(e) => {
                          setNewImageUrlInput(e.target.value);
                          if (urlInputError) setUrlInputError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddUrlToGallery();
                          }
                        }}
                        placeholder="https://... افزودن تصویر با لینک مستقیم"
                        className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] pr-9 pl-3 py-2 text-xs text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddUrlToGallery}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>افزودن لینک</span>
                    </button>
                  </div>
                  {urlInputError && (
                    <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3 py-2 text-xs text-[var(--exo-danger-text)] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{urlInputError}</span>
                    </div>
                  )}
                </div>
              </section>

              {/* Section 4: Product Description */}
              <section className="space-y-2">
                <label
                  htmlFor="edit-prod-desc"
                  className="block text-xs font-bold text-[var(--exo-text-primary)]"
                >
                  ۴. معرفی و توضیحات فارسی محصول
                </label>
                <textarea
                  id="edit-prod-desc"
                  rows={4}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="توضیحات کامل و تخصصی کالا برای خریداران و موتورهای جستجو..."
                  className="w-full rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--exo-text-primary)] leading-6 focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                />
              </section>

              {/* Section 5: Structured Technical Specifications Editor */}
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--exo-divider)] pb-2">
                  <h3 className="text-xs font-bold text-[var(--exo-text-primary)]">
                    ۵. مشخصات فنی ساختاریافته ({toPersianDigits(editSpecs.length)} ردیف)
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddSpecRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-2.5 py-1 text-xs font-semibold text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>افزودن ویژگی</span>
                  </button>
                </div>

                {editSpecs.length === 0 ? (
                  <p className="text-xs text-[var(--exo-text-muted)]">
                    ردیفی ثبت نشده است. با دکمه «افزودن ویژگی» یا «دریافت از دیجیکالا» می‌توانید مشخصات را اضافه کنید.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto mini-scrollbar pl-1">
                    {editSpecs.map((spec, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={spec.group ?? ''}
                          onChange={(e) => handleUpdateSpecRow(idx, 'group', e.target.value)}
                          placeholder="گروه (اختیاری)"
                          className="sm:col-span-3 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-2.5 py-1.5 text-xs text-[var(--exo-text-body)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={spec.label}
                          onChange={(e) => handleUpdateSpecRow(idx, 'label', e.target.value)}
                          placeholder="نام ویژگی (مثلاً حافظه)"
                          className="sm:col-span-4 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-2.5 py-1.5 text-xs font-medium text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={spec.value}
                          onChange={(e) => handleUpdateSpecRow(idx, 'value', e.target.value)}
                          placeholder="مقدار ویژگی"
                          className="sm:col-span-4 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-2.5 py-1.5 text-xs text-[var(--exo-text-primary)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none"
                        />
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveSpecRow(idx)}
                            aria-label="حذف ردیف ویژگی"
                            className="rounded-lg border border-[var(--exo-border)] p-1.5 text-[var(--exo-text-muted)] hover:border-[var(--exo-danger-border)] hover:bg-[var(--exo-danger-bg)] hover:text-[var(--exo-danger-text)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {editError && (
                <div className="rounded-xl border border-[var(--exo-danger-border)] bg-[var(--exo-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--exo-danger-text)]">
                  {editError}
                </div>
              )}

              {editSuccess && (
                <div className="rounded-xl border border-[var(--exo-accent-border)] bg-[var(--exo-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--exo-accent-text)] flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[var(--exo-accent)] shrink-0" aria-hidden="true" />
                  <span>{editSuccess}</span>
                </div>
              )}

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-2.5 border-t border-[var(--exo-border)] pt-4">
                <button
                  type="button"
                  onClick={closeEditor}
                  className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-2 text-xs sm:text-sm font-medium text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] cursor-pointer"
                >
                  بستن
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-xl bg-[var(--exo-accent)] px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {savingEdit ? 'در حال ذخیره‌سازی...' : 'ذخیره تغییرات محصول'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
