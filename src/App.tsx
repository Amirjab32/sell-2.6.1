import { Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminBannerManager } from './components/AdminBannerManager';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutPage } from './components/CheckoutPage';
import { CustomerAccountPage } from './components/CustomerAccountPage';
import { FilterSidebar } from './components/FilterSidebar';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HeroBannerSlider } from './components/HeroBannerSlider';
import { AboutPage, ContactPage, WarrantyPage } from './components/InfoPages';
import { MockPaymentPage } from './components/MockPaymentPage';
import { ConsultationModal, OrderInquiryModal } from './components/Modals';
import { MyOrdersPage } from './components/MyOrdersPage';
import { OrderResultPage } from './components/OrderResultPage';
import { OrderTrackPage } from './components/OrderTrackPage';
import { ProductCard } from './components/ProductCard';
import { ProductDetailPage } from './components/ProductDetailPage';
import { SortToolbar } from './components/SortToolbar';
import { CatalogSkeleton, EmptyCatalogState, ErrorState } from './components/States';
import {
  addProductToCartList,
  getCartTotalCount,
  readStoredCart,
  updateCartItemQuantityList,
  writeStoredCart,
} from './lib/cart';
import { DEFAULT_SITE_SETTINGS } from './lib/categories';
import { DEFAULT_HERO_BANNERS } from './lib/default-banners';
import { toPersianDigits } from './lib/format';
import type {
  CartItem,
  CatalogResponse,
  CatalogSort,
  CustomerProfile,
  PublicBanner,
  PublicProduct,
  SiteSettings,
} from './types/catalog';

const THEME_STORAGE_KEY = 'exo_theme';
const ADMIN_ROUTE_PATH = '/aدmin';

function isHiddenAdminPath(pathname: string): boolean {
  try {
    const decoded = decodeURIComponent(pathname).replace(/\/+$/, '');
    return decoded === ADMIN_ROUTE_PATH;
  } catch {
    return false;
  }
}

function extractProductSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/product\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function normalizeAppPath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

interface ParsedUrlFilters {
  category: string;
  brand: string;
  q: string;
  onlyAvailable: boolean;
  sort: CatalogSort;
  openConsultation: boolean;
}

function parseFiltersFromUrlSearch(search: string): ParsedUrlFilters {
  const params = new URLSearchParams(search);
  const rawSort = params.get('sort');
  const validSort: CatalogSort =
    rawSort === 'cheapest' || rawSort === 'expensive' || rawSort === 'newest' || rawSort === 'in_stock_first'
      ? rawSort
      : 'in_stock_first';

  return {
    category: params.get('category') ?? '',
    brand: params.get('brand') ?? '',
    q: params.get('q') ?? '',
    onlyAvailable: params.get('onlyAvailable') === 'true' || params.get('onlyAvailable') === '1',
    sort: validSort,
    openConsultation: params.get('action') === 'consultation',
  };
}

function buildCatalogUrl(filters: {
  category: string;
  brand: string;
  q: string;
  onlyAvailable: boolean;
  sort: CatalogSort;
}): string {
  const params = new URLSearchParams();
  if (filters.category) params.set('category', filters.category);
  if (filters.brand) params.set('brand', filters.brand);
  const trimmedQ = filters.q.trim();
  if (trimmedQ) params.set('q', trimmedQ);
  if (filters.onlyAvailable) params.set('onlyAvailable', 'true');
  if (filters.sort !== 'in_stock_first') params.set('sort', filters.sort);
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  const initialFilters: ParsedUrlFilters =
    typeof window !== 'undefined'
      ? parseFiltersFromUrlSearch(window.location.search)
      : {
          category: '',
          brand: '',
          q: '',
          onlyAvailable: false,
          sort: 'in_stock_first',
          openConsultation: false,
        };

  // Filter & Sort states (hydrating initial URL params for banner links and deep links)
  const [searchQuery, setSearchQuery] = useState(initialFilters.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialFilters.q.trim());
  const [selectedCategory, setSelectedCategory] = useState(initialFilters.category);
  const [selectedBrand, setSelectedBrand] = useState(initialFilters.brand);
  const [onlyAvailable, setOnlyAvailable] = useState(initialFilters.onlyAvailable);
  const [minPriceInput, setMinPriceInput] = useState('');
  const [maxPriceInput, setMaxPriceInput] = useState('');
  const [appliedMinPrice, setAppliedMinPrice] = useState('');
  const [appliedMaxPrice, setAppliedMaxPrice] = useState('');
  const [sort, setSort] = useState<CatalogSort>(initialFilters.sort);
  const [page, setPage] = useState(1);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Theme state (defaults to soft tinted light, persisted in localStorage.exo_theme)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Data states
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [featuredProducts, setFeaturedProducts] = useState<PublicProduct[]>([]);
  const [banners, setBanners] = useState<PublicBanner[]>([]);
  const [bannersLoading, setBannersLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Cart & Customer states
  const [cartItems, setCartItems] = useState<CartItem[]>(() => readStoredCart());
  const [cartOpen, setCartOpen] = useState(false);
  const [customer, setCustomer] = useState<CustomerProfile | null>(null);
  const [customerSessionToken, setCustomerSessionToken] = useState<string | null>(null);
  const [customerAuthLoading, setCustomerAuthLoading] = useState(true);

  useEffect(() => {
    writeStoredCart(cartItems);
  }, [cartItems]);

  useEffect(() => {
    let active = true;
    const hydrateCustomerSession = async () => {
      try {
        const res = await fetch('/api/customer/me', { credentials: 'same-origin' });
        if (!active) return;
        if (res.ok) {
          const json = (await res.json()) as { customer?: CustomerProfile };
          if (json.customer) {
            setCustomer(json.customer);
          }
        }
      } catch {
        // Ignore transient errors on guest visits
      } finally {
        if (active) setCustomerAuthLoading(false);
      }
    };
    hydrateCustomerSession();
    return () => {
      active = false;
    };
  }, []);

  const handleAddToCart = useCallback((product: PublicProduct) => {
    setCartItems((prev) => addProductToCartList(prev, product, 1));
    setCartOpen(true);
  }, []);

  const handleUpdateCartQuantity = useCallback((productId: string, quantity: number) => {
    setCartItems((prev) => updateCartItemQuantityList(prev, productId, quantity));
  }, []);

  const handleRemoveCartItem = useCallback((productId: string) => {
    setCartItems((prev) => prev.filter((item) => item.productId !== productId));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const handleCustomerAuthenticated = useCallback((token: string, nextCustomer: CustomerProfile) => {
    setCustomerSessionToken(token);
    setCustomer(nextCustomer);
  }, []);

  const handleCustomerLogout = useCallback(async () => {
    try {
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      if (customerSessionToken) {
        headers['X-Customer-Session'] = customerSessionToken;
      }
      await fetch('/api/customer/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
      });
    } catch {
      // ignore
    } finally {
      setCustomerSessionToken(null);
      setCustomer(null);
    }
  }, [customerSessionToken]);

  // Modals
  const [consultOpen, setConsultOpen] = useState(initialFilters.openConsultation);
  const [inquiryProduct, setInquiryProduct] = useState<PublicProduct | null>(null);

  const catalogSectionRef = useRef<HTMLElement | null>(null);
  const initialRobotsRef = useRef<string | null>(null);
  const prevDebouncedQueryRef = useRef<string>(initialFilters.q.trim());

  const normalizedPath = normalizeAppPath(pathname);
  const isAdminPage = isHiddenAdminPath(pathname);
  const isCheckoutPage = normalizedPath === '/checkout';
  const isMockPaymentPage = normalizedPath === '/payment/mock';
  const isOrderResultPage = normalizedPath === '/order-result';
  const isOrdersPage = normalizedPath === '/orders';
  const isAccountPage = normalizedPath === '/account';
  const isTrackOrderPage = normalizedPath === '/track-order';
  const isAboutPage = normalizedPath === '/about';
  const isContactPage = normalizedPath === '/contact';
  const isWarrantyPage = normalizedPath === '/warranty';
  const isInfoPage = isAboutPage || isContactPage || isWarrantyPage;
  const isUtilityPage =
    isCheckoutPage ||
    isMockPaymentPage ||
    isOrderResultPage ||
    isOrdersPage ||
    isAccountPage ||
    isTrackOrderPage;
  const productSlug =
    isAdminPage || isUtilityPage || isInfoPage ? null : extractProductSlugFromPath(pathname);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const existingRobots = document.querySelector('meta[name="robots"]');
    if (initialRobotsRef.current === null) {
      initialRobotsRef.current = existingRobots?.getAttribute('content') ?? '';
    }

    if (isAdminPage || isUtilityPage) {
      document.title = isAdminPage
        ? 'پنل مدیریت | اگزو تک'
        : isCheckoutPage
          ? 'تکمیل سفارش و پرداخت | اگزو تک'
          : isMockPaymentPage
            ? 'درگاه پرداخت آزمایشی | اگزو تک'
            : isOrderResultPage
              ? 'نتیجه پرداخت سفارش | اگزو تک'
              : isAccountPage
                ? 'حساب کاربری و سفارش‌ها | اگزو تک'
                : isTrackOrderPage
                  ? 'پیگیری وضعیت سفارش | اگزو تک'
                  : 'سفارش‌های من | اگزو تک';
      let robotsEl = existingRobots;
      if (!robotsEl) {
        robotsEl = document.createElement('meta');
        robotsEl.setAttribute('name', 'robots');
        document.head.appendChild(robotsEl);
      }
      robotsEl.setAttribute('content', 'noindex, nofollow');
      return;
    }

    if (existingRobots) {
      if (initialRobotsRef.current) {
        existingRobots.setAttribute('content', initialRobotsRef.current);
      } else {
        existingRobots.remove();
      }
    }

    if (isInfoPage) {
      const infoTitle = isAboutPage
        ? 'درباره اگزو تک | فروشگاه تخصصی سخت‌افزار و تجهیزات گیمینگ'
        : isContactPage
          ? 'تماس با اگزو تک | مشاوره خرید و پشتیبانی سفارش‌ها'
          : 'شرایط گارانتی، تضمین اصالت کالا و نحوه ارسال | اگزو تک';
      const infoDesc = isAboutPage
        ? 'آشنایی با فروشگاه تخصصی سخت‌افزار اگزو تک، استانداردهای اصالت کالا، قیمت‌گذاری شفاف و خدمات مشاوره خرید قطعات کامپیوتر و گیمینگ.'
        : isContactPage
          ? 'راه‌های ارتباطی مستقیم با فروشگاه تخصصی اگزو تک شامل تلفن فروش، ساعات پاسخ‌گویی، نشانی و پیام‌رسان‌های واتساپ و تلگرام.'
          : 'بررسی شرایط گارانتی معتبر، مهلت ۷ روزه بررسی سلامت فنی، تضمین اصالت کالا و نحوه بسته‌بندی و ارسال سفارش‌ها در اگزو تک.';
      document.title = infoTitle;
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) {
        metaDesc.setAttribute('content', infoDesc);
      }
      return;
    }

    if (productSlug) return;

    let nextTitle = 'اگزو تک | فروشگاه تخصصی سخت‌افزار، لپ‌تاپ و تجهیزات گیمینگ';
    let nextDesc =
      'فروشگاه تخصصی سخت‌افزار کامپیوتر، کارت گرافیک، لپ‌تاپ گیمینگ، مانیتور و تجهیزات حرفه‌ای گیمینگ با قیمت‌های به‌روز و گارانتی معتبر.';

    if (selectedCategory && !selectedBrand && !debouncedQuery) {
      nextTitle = `قیمت و خرید ${selectedCategory} | اگزو تک`;
      nextDesc = `مشاهده لیست قیمت روز، مشخصات فنی و خرید انواع ${selectedCategory} با گارانتی معتبر در فروشگاه تخصصی اگزو تک.`;
    } else if (selectedBrand && !selectedCategory && !debouncedQuery) {
      nextTitle = `محصولات برند ${selectedBrand} | فروشگاه اگزو تک`;
      nextDesc = `لیست قیمت روز و مشخصات فنی محصولات سخت‌افزاری و گیمینگ برند ${selectedBrand} در فروشگاه اگزو تک.`;
    } else if (selectedCategory && selectedBrand) {
      nextTitle = `${selectedCategory} برند ${selectedBrand} | اگزو تک`;
      nextDesc = `مشاهده لیست قیمت و خرید ${selectedCategory} برند ${selectedBrand} در فروشگاه تخصصی اگزو تک.`;
    } else if (debouncedQuery) {
      nextTitle = `جستجوی «${debouncedQuery}» | اگزو تک`;
      nextDesc = `نتایج جستجو برای ${debouncedQuery} در فروشگاه تخصصی سخت‌افزار و تجهیزات گیمینگ اگزو تک.`;
    }

    document.title = nextTitle;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', nextDesc);
    }
  }, [
    isAdminPage,
    isUtilityPage,
    isInfoPage,
    isAboutPage,
    isContactPage,
    isWarrantyPage,
    isCheckoutPage,
    isMockPaymentPage,
    isOrderResultPage,
    isOrdersPage,
    isAccountPage,
    isTrackOrderPage,
    productSlug,
    selectedCategory,
    selectedBrand,
    debouncedQuery,
  ]);

  const syncCatalogUrl = useCallback(
    (
      next: {
        category: string;
        brand: string;
        q: string;
        onlyAvailable: boolean;
        sort: CatalogSort;
      },
      historyMode: 'replace' | 'push' = 'replace'
    ) => {
      if (typeof window === 'undefined') return;
      const currentPath = window.location.pathname;
      if (
        currentPath !== '/' ||
        isHiddenAdminPath(currentPath) ||
        Boolean(extractProductSlugFromPath(currentPath))
      ) {
        return;
      }
      const nextUrl = buildCatalogUrl(next);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull === nextUrl) return;
      if (historyMode === 'push') {
        window.history.pushState({}, '', nextUrl);
      } else {
        window.history.replaceState({}, '', nextUrl);
      }
    },
    []
  );

  const applyUrlFilters = useCallback((search: string) => {
    const parsed = parseFiltersFromUrlSearch(search);
    setSelectedCategory(parsed.category);
    setSelectedBrand(parsed.brand);
    setSearchQuery(parsed.q);
    const trimmedQ = parsed.q.trim();
    setDebouncedQuery(trimmedQ);
    prevDebouncedQueryRef.current = trimmedQ;
    setOnlyAvailable(parsed.onlyAvailable);
    setSort(parsed.sort);
    setMinPriceInput('');
    setMaxPriceInput('');
    setAppliedMinPrice('');
    setAppliedMaxPrice('');
    setPage(1);
    if (parsed.openConsultation) {
      setConsultOpen(true);
    }
  }, []);

  // Browser history navigation listener
  useEffect(() => {
    const onPopState = () => {
      const nextPath = window.location.pathname;
      setPathname(nextPath);
      const norm = normalizeAppPath(nextPath);
      const isNonCatalog =
        isHiddenAdminPath(nextPath) ||
        Boolean(extractProductSlugFromPath(nextPath)) ||
        norm === '/about' ||
        norm === '/contact' ||
        norm === '/warranty' ||
        norm === '/checkout' ||
        norm === '/payment/mock' ||
        norm === '/order-result' ||
        norm === '/orders' ||
        norm === '/account' ||
        norm === '/track-order';
      if (!isNonCatalog) {
        applyUrlFilters(window.location.search);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyUrlFilters]);

  const navigateTo = useCallback(
    (nextTarget: string) => {
      const resolved = new URL(nextTarget, window.location.origin);
      const nextFull = `${resolved.pathname}${resolved.search}${resolved.hash}`;
      const currentFull = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (currentFull !== nextFull) {
        window.history.pushState({}, '', nextFull);
      }
      setPathname(resolved.pathname);

      const norm = normalizeAppPath(resolved.pathname);
      const targetIsAdmin = isHiddenAdminPath(resolved.pathname);
      const targetIsProduct = Boolean(extractProductSlugFromPath(resolved.pathname));
      const targetIsInfo =
        norm === '/about' || norm === '/contact' || norm === '/warranty';
      const targetIsUtility =
        norm === '/checkout' ||
        norm === '/payment/mock' ||
        norm === '/order-result' ||
        norm === '/orders' ||
        norm === '/account' ||
        norm === '/track-order';

      if (!targetIsAdmin && !targetIsProduct && !targetIsInfo && !targetIsUtility) {
        applyUrlFilters(resolved.search);
        if (resolved.search && !resolved.searchParams.has('action')) {
          setTimeout(() => {
            catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [applyUrlFilters]
  );

  // Debounce live search query for main catalog filtering
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
      if (prevDebouncedQueryRef.current !== trimmed) {
        prevDebouncedQueryRef.current = trimmed;
        syncCatalogUrl({
          category: selectedCategory,
          brand: selectedBrand,
          q: trimmed,
          onlyAvailable,
          sort,
        });
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory, selectedBrand, onlyAvailable, sort, syncCatalogUrl]);

  // Fetch active hero banner slides with built-in fallback only before DB banners are initialized or in static preview
  const fetchBanners = useCallback(async () => {
    setBannersLoading(true);
    try {
      const res = await fetch('/api/banners');
      if (res.ok) {
        const json = (await res.json()) as {
          items?: PublicBanner[];
          totalCount?: number;
          seeded?: boolean;
        };
        const items = Array.isArray(json.items) ? json.items : [];
        if (items.length > 0) {
          setBanners(items);
        } else if (!json.seeded && (json.totalCount === 0 || json.totalCount === undefined)) {
          setBanners(DEFAULT_HERO_BANNERS);
        } else {
          setBanners([]);
        }
      } else {
        setBanners(DEFAULT_HERO_BANNERS);
      }
    } catch {
      setBanners(DEFAULT_HERO_BANNERS);
    } finally {
      setBannersLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBanners();
  }, [fetchBanners]);

  // Fetch filtered catalog
  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '12');
      params.set('sort', sort);
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (selectedCategory) params.set('category', selectedCategory);
      if (selectedBrand) params.set('brand', selectedBrand);
      if (onlyAvailable) params.set('onlyAvailable', 'true');
      if (appliedMinPrice) params.set('minPrice', appliedMinPrice);
      if (appliedMaxPrice) params.set('maxPrice', appliedMaxPrice);

      const res = await fetch(`/api/catalog?${params.toString()}`);
      if (!res.ok) {
        throw new Error('خطا در دریافت کاتالوگ محصولات از سرور.');
      }
      const json = (await res.json()) as CatalogResponse;
      setCatalog(json);
      if (json.siteSettings) {
        setSiteSettings(json.siteSettings);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [
    page,
    sort,
    debouncedQuery,
    selectedCategory,
    selectedBrand,
    onlyAvailable,
    appliedMinPrice,
    appliedMaxPrice,
  ]);

  const featuredEnabled = siteSettings.featuredSection.enabled;
  const featuredLimit = siteSettings.featuredSection.limit;

  const fetchFeaturedProducts = useCallback(async () => {
    if (!featuredEnabled) {
      setFeaturedProducts([]);
      return;
    }
    try {
      const safeLimit = Math.max(1, Math.min(12, Math.floor(featuredLimit)));
      const res = await fetch(`/api/catalog?featured=1&limit=${safeLimit}&sort=in_stock_first`);
      if (res.ok) {
        const json = (await res.json()) as CatalogResponse;
        setFeaturedProducts(
          Array.isArray(json.items)
            ? json.items.filter((p) => p.is_featured).slice(0, safeLimit)
            : []
        );
      }
    } catch {
      // keep existing featured list on transient network failure
    }
  }, [featuredEnabled, featuredLimit]);

  useEffect(() => {
    if (!productSlug && !isAdminPage && !isUtilityPage && !isInfoPage) {
      fetchCatalog();
    }
  }, [productSlug, isAdminPage, isUtilityPage, isInfoPage, fetchCatalog]);

  useEffect(() => {
    if ((isUtilityPage || isInfoPage) && !catalog) {
      fetch('/api/settings')
        .then((res) => (res.ok ? res.json() : null))
        .then((json: { settings?: SiteSettings } | null) => {
          if (json?.settings) setSiteSettings(json.settings);
        })
        .catch(() => {});
    }
  }, [isUtilityPage, isInfoPage, catalog]);

  useEffect(() => {
    if (!productSlug && !isAdminPage && !isUtilityPage && !isInfoPage) {
      fetchFeaturedProducts();
    }
  }, [productSlug, isAdminPage, isUtilityPage, isInfoPage, fetchFeaturedProducts]);

  const hasActiveFilters = Boolean(
    debouncedQuery ||
      selectedCategory ||
      selectedBrand ||
      onlyAvailable ||
      appliedMinPrice ||
      appliedMaxPrice ||
      sort !== 'in_stock_first'
  );

  const resetFilterStates = useCallback(() => {
    setSearchQuery('');
    setDebouncedQuery('');
    prevDebouncedQueryRef.current = '';
    setSelectedCategory('');
    setSelectedBrand('');
    setOnlyAvailable(false);
    setMinPriceInput('');
    setMaxPriceInput('');
    setAppliedMinPrice('');
    setAppliedMaxPrice('');
    setSort('in_stock_first');
    setPage(1);
  }, []);

  const resetAllFilters = useCallback(() => {
    resetFilterStates();
    syncCatalogUrl({
      category: '',
      brand: '',
      q: '',
      onlyAvailable: false,
      sort: 'in_stock_first',
    });
  }, [resetFilterStates, syncCatalogUrl]);

  const handleNavigateHome = useCallback(() => {
    resetFilterStates();
    if (`${window.location.pathname}${window.location.search}` !== '/') {
      window.history.pushState({}, '', '/');
    }
    setPathname('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [resetFilterStates]);

  const handleHeaderFilterSelect = useCallback(
    (opts: { category?: string; brand?: string; q?: string }) => {
      const nextCategory = opts.category ?? '';
      const nextBrand = opts.brand ?? '';
      const nextQ = opts.q ?? '';
      const trimmedQ = nextQ.trim();
      setSelectedCategory(nextCategory);
      setSelectedBrand(nextBrand);
      setSearchQuery(nextQ);
      setDebouncedQuery(trimmedQ);
      prevDebouncedQueryRef.current = trimmedQ;
      setOnlyAvailable(false);
      setSort('in_stock_first');
      setPage(1);
      const nextUrl = buildCatalogUrl({
        category: nextCategory,
        brand: nextBrand,
        q: trimmedQ,
        onlyAvailable: false,
        sort: 'in_stock_first',
      });
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      setPathname('/');
      setTimeout(() => {
        catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    },
    []
  );

  const handleSubmitSearch = useCallback(
    (val: string) => {
      const trimmedVal = val.trim();
      setSearchQuery(val);
      setDebouncedQuery(trimmedVal);
      prevDebouncedQueryRef.current = trimmedVal;
      setPage(1);
      const nextUrl = buildCatalogUrl({
        category: selectedCategory,
        brand: selectedBrand,
        q: trimmedVal,
        onlyAvailable,
        sort,
      });
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      setPathname('/');
      setTimeout(() => {
        catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    },
    [selectedCategory, selectedBrand, onlyAvailable, sort]
  );

  const isDatabaseEmpty = Boolean(catalog && catalog.totalCatalogCount === 0);

  const cartTotalCount = getCartTotalCount(cartItems);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--exo-canvas)] text-[var(--exo-text-primary)] transition-colors duration-200">
      <Header
        theme={theme}
        onToggleTheme={handleToggleTheme}
        searchQuery={searchQuery}
        selectedCategory={selectedCategory}
        onSearchChange={setSearchQuery}
        onSubmitSearch={handleSubmitSearch}
        onSelectFilter={handleHeaderFilterSelect}
        onNavigateHome={handleNavigateHome}
        onNavigateProduct={(slug) => navigateTo(`/product/${encodeURIComponent(slug)}`)}
        onOpenConsultation={() => setConsultOpen(true)}
        cartCount={cartTotalCount}
        onOpenCart={() => setCartOpen(true)}
        customerLoggedIn={Boolean(customer)}
        onNavigateOrders={() => navigateTo('/orders')}
        onNavigateAccount={() => navigateTo('/account')}
        onNavigateTrackOrder={() => navigateTo('/track-order')}
        storeContact={siteSettings.storeContact}
      />

      <main className="flex-1">
        {isAdminPage ? (
          <AdminBannerManager
            onNavigateHome={handleNavigateHome}
            onBannersChanged={fetchBanners}
            onSettingsUpdated={setSiteSettings}
          />
        ) : isCheckoutPage ? (
          <CheckoutPage
            cartItems={cartItems}
            checkoutSettings={siteSettings.checkoutSettings}
            customer={customer}
            customerSessionToken={customerSessionToken}
            customerAuthLoading={customerAuthLoading}
            onAuthenticated={handleCustomerAuthenticated}
            onCustomerUpdated={setCustomer}
            onLogout={handleCustomerLogout}
            onOpenCart={() => setCartOpen(true)}
            onNavigateHome={handleNavigateHome}
            onNavigateOrders={() => navigateTo('/account')}
            onNavigatePath={navigateTo}
          />
        ) : isMockPaymentPage ? (
          <MockPaymentPage onNavigateHome={handleNavigateHome} />
        ) : isOrderResultPage ? (
          <OrderResultPage
            customerSessionToken={customerSessionToken}
            onClearCart={handleClearCart}
            onNavigateHome={handleNavigateHome}
            onNavigateCheckout={() => navigateTo('/checkout')}
            onNavigateOrders={() => navigateTo('/account')}
          />
        ) : isOrdersPage ? (
          <MyOrdersPage
            customer={customer}
            customerSessionToken={customerSessionToken}
            customerAuthLoading={customerAuthLoading}
            onAuthenticated={handleCustomerAuthenticated}
            onLogout={handleCustomerLogout}
            onNavigateHome={handleNavigateHome}
          />
        ) : isAccountPage ? (
          <CustomerAccountPage
            customer={customer}
            customerSessionToken={customerSessionToken}
            customerAuthLoading={customerAuthLoading}
            onAuthenticated={handleCustomerAuthenticated}
            onCustomerUpdated={setCustomer}
            onLogout={handleCustomerLogout}
            onNavigateHome={handleNavigateHome}
            onNavigateTrackOrder={(code, phone) => {
              if (code && phone) {
                const qs = new URLSearchParams({ orderCode: code, phone });
                navigateTo(`/track-order?${qs.toString()}`);
              } else {
                navigateTo('/track-order');
              }
            }}
          />
        ) : isTrackOrderPage ? (
          <OrderTrackPage
            onNavigateHome={handleNavigateHome}
            onNavigateAccount={() => navigateTo('/account')}
          />
        ) : isAboutPage ? (
          <AboutPage
            onNavigatePath={navigateTo}
            onOpenConsultation={() => setConsultOpen(true)}
          />
        ) : isContactPage ? (
          <ContactPage
            storeContact={siteSettings.storeContact}
            onNavigatePath={navigateTo}
            onOpenConsultation={() => setConsultOpen(true)}
          />
        ) : isWarrantyPage ? (
          <WarrantyPage
            checkoutSettings={siteSettings.checkoutSettings}
            onNavigatePath={navigateTo}
            onOpenConsultation={() => setConsultOpen(true)}
          />
        ) : productSlug ? (
          <ProductDetailPage
            slug={productSlug}
            onNavigateHome={handleNavigateHome}
            onNavigateCategory={(cat) => navigateTo(`/?category=${encodeURIComponent(cat)}`)}
            onNavigateBrand={(brand) => navigateTo(`/?brand=${encodeURIComponent(brand)}`)}
            onNavigateProduct={(slug) => navigateTo(`/product/${encodeURIComponent(slug)}`)}
            onOpenOrderInquiry={(product) => setInquiryProduct(product)}
            onAddToCart={handleAddToCart}
            cartQuantity={
              cartItems.find((item) => item.slug === productSlug || item.productId === productSlug)
                ?.quantity ?? 0
            }
            onOpenCart={() => setCartOpen(true)}
            onSiteSettingsLoaded={setSiteSettings}
          />
        ) : (
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-5 sm:py-6 space-y-6">
            {/* Full-Width Rounded Hero Banner Carousel */}
            {!hasActiveFilters && (!isDatabaseEmpty || banners.length > 0) && (
              <HeroBannerSlider
                banners={banners}
                loading={bannersLoading}
                onSelectFilter={handleHeaderFilterSelect}
                onNavigateProduct={(slug) => navigateTo(`/product/${encodeURIComponent(slug)}`)}
                onNavigatePath={navigateTo}
              />
            )}

            {/* Luxury Dark Gaming Showcase for Featured Products (is_featured) */}
            {!hasActiveFilters && siteSettings.featuredSection.enabled && featuredProducts.length > 0 && (
              <section
                aria-label={siteSettings.featuredSection.title || 'محصولات ویژه اگزو تک'}
                className="relative overflow-hidden rounded-2xl bg-[#141B29] border border-[#232E42] p-5 sm:p-6 shadow-[0_14px_34px_-14px_rgba(15,23,42,0.32)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-24 right-10 h-64 w-64 rounded-full bg-emerald-500/12 blur-3xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-24 left-8 h-56 w-56 rounded-full bg-emerald-400/8 blur-3xl"
                />

                <div className="relative z-10 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-400 shrink-0">
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div>
                        <h2 className="text-base sm:text-lg font-extrabold text-slate-100">
                          {siteSettings.featuredSection.title}
                        </h2>
                        {siteSettings.featuredSection.subtitle && (
                          <p className="text-xs text-slate-400">
                            {siteSettings.featuredSection.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="text-xs font-medium text-emerald-300/90 tabular-nums">
                      {toPersianDigits(featuredProducts.length)} کالای ویژه
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {featuredProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        variant="featuredDark"
                        onNavigateProduct={(slug) =>
                          navigateTo(`/product/${encodeURIComponent(slug)}`)
                        }
                      />
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Catalog Section: Right Accordion Sidebar + Left 3-Column Grid */}
            <section ref={catalogSectionRef} className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
                <h1 className="text-lg sm:text-xl font-extrabold text-[var(--exo-text-primary)] tracking-tight">
                  {selectedCategory && selectedBrand
                    ? `${selectedCategory} برند ${selectedBrand}`
                    : selectedCategory
                      ? `خرید و قیمت ${selectedCategory}`
                      : selectedBrand
                        ? `محصولات برند ${selectedBrand}`
                        : debouncedQuery
                          ? `نتایج جستجو برای «${debouncedQuery}»`
                          : 'فروشگاه تخصصی سخت‌افزار، لپ‌تاپ و تجهیزات گیمینگ اگزو تک'}
                </h1>
              </div>
              {isDatabaseEmpty ? (
                loading ? (
                  <CatalogSkeleton />
                ) : (
                  <EmptyCatalogState
                    isDatabaseEmpty={true}
                    onResetFilters={resetAllFilters}
                    onRetry={() => {
                      fetchBanners();
                      fetchCatalog();
                    }}
                  />
                )
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <FilterSidebar
                    categories={catalog?.facets.categories ?? []}
                    brands={catalog?.facets.brands ?? []}
                    selectedCategory={selectedCategory}
                    selectedBrand={selectedBrand}
                    onlyAvailable={onlyAvailable}
                    minPriceInput={minPriceInput}
                    maxPriceInput={maxPriceInput}
                    appliedMinPrice={appliedMinPrice}
                    appliedMaxPrice={appliedMaxPrice}
                    totalResults={catalog?.pagination.total ?? 0}
                    hasActiveFilters={hasActiveFilters}
                    mobileOpen={mobileFiltersOpen}
                    onCloseMobile={() => setMobileFiltersOpen(false)}
                    onCategoryChange={(val) => {
                      setSelectedCategory(val);
                      setPage(1);
                      syncCatalogUrl({
                        category: val,
                        brand: selectedBrand,
                        q: debouncedQuery,
                        onlyAvailable,
                        sort,
                      });
                    }}
                    onBrandChange={(val) => {
                      setSelectedBrand(val);
                      setPage(1);
                      syncCatalogUrl({
                        category: selectedCategory,
                        brand: val,
                        q: debouncedQuery,
                        onlyAvailable,
                        sort,
                      });
                    }}
                    onOnlyAvailableChange={(val) => {
                      setOnlyAvailable(val);
                      setPage(1);
                      syncCatalogUrl({
                        category: selectedCategory,
                        brand: selectedBrand,
                        q: debouncedQuery,
                        onlyAvailable: val,
                        sort,
                      });
                    }}
                    onMinPriceChange={setMinPriceInput}
                    onMaxPriceChange={setMaxPriceInput}
                    onApplyPriceRange={() => {
                      setAppliedMinPrice(minPriceInput.trim());
                      setAppliedMaxPrice(maxPriceInput.trim());
                      setPage(1);
                    }}
                    onClearPriceRange={() => {
                      setMinPriceInput('');
                      setMaxPriceInput('');
                      setAppliedMinPrice('');
                      setAppliedMaxPrice('');
                      setPage(1);
                    }}
                    onResetFilters={resetAllFilters}
                  />

                  <div className="lg:col-span-9 space-y-4">
                    <SortToolbar
                      sort={sort}
                      totalResults={catalog?.pagination.total ?? 0}
                      searchQuery={debouncedQuery}
                      selectedCategory={selectedCategory}
                      selectedBrand={selectedBrand}
                      onlyAvailable={onlyAvailable}
                      appliedMinPrice={appliedMinPrice}
                      appliedMaxPrice={appliedMaxPrice}
                      onSortChange={(val) => {
                        setSort(val);
                        setPage(1);
                        syncCatalogUrl({
                          category: selectedCategory,
                          brand: selectedBrand,
                          q: debouncedQuery,
                          onlyAvailable,
                          sort: val,
                        });
                      }}
                      onOpenMobileFilters={() => setMobileFiltersOpen(true)}
                      onClearSearch={() => {
                        setSearchQuery('');
                        setDebouncedQuery('');
                        prevDebouncedQueryRef.current = '';
                        setPage(1);
                        syncCatalogUrl({
                          category: selectedCategory,
                          brand: selectedBrand,
                          q: '',
                          onlyAvailable,
                          sort,
                        });
                      }}
                      onClearCategory={() => {
                        setSelectedCategory('');
                        setPage(1);
                        syncCatalogUrl({
                          category: '',
                          brand: selectedBrand,
                          q: debouncedQuery,
                          onlyAvailable,
                          sort,
                        });
                      }}
                      onClearBrand={() => {
                        setSelectedBrand('');
                        setPage(1);
                        syncCatalogUrl({
                          category: selectedCategory,
                          brand: '',
                          q: debouncedQuery,
                          onlyAvailable,
                          sort,
                        });
                      }}
                      onClearOnlyAvailable={() => {
                        setOnlyAvailable(false);
                        setPage(1);
                        syncCatalogUrl({
                          category: selectedCategory,
                          brand: selectedBrand,
                          q: debouncedQuery,
                          onlyAvailable: false,
                          sort,
                        });
                      }}
                      onClearMinPrice={() => {
                        setMinPriceInput('');
                        setAppliedMinPrice('');
                        setPage(1);
                      }}
                      onClearMaxPrice={() => {
                        setMaxPriceInput('');
                        setAppliedMaxPrice('');
                        setPage(1);
                      }}
                      onResetFilters={resetAllFilters}
                    />

                    {loading ? (
                      <CatalogSkeleton />
                    ) : error ? (
                      <ErrorState
                        message={error}
                        onRetry={() => {
                          fetchBanners();
                          fetchCatalog();
                        }}
                      />
                    ) : !catalog || catalog.items.length === 0 ? (
                      <EmptyCatalogState
                        isDatabaseEmpty={false}
                        onResetFilters={resetAllFilters}
                        onRetry={() => {
                          fetchBanners();
                          fetchCatalog();
                        }}
                      />
                    ) : (
                      <>
                        <div
                          data-testid="catalog-grid"
                          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4"
                        >
                          {catalog.items.map((product) => (
                            <ProductCard
                              key={product.id}
                              product={product}
                              onNavigateProduct={(slug) =>
                                navigateTo(`/product/${encodeURIComponent(slug)}`)
                              }
                            />
                          ))}
                        </div>

                        {/* Pagination */}
                        {catalog.pagination.totalPages > 1 && (
                          <div className="flex items-center justify-center gap-2 pt-4">
                            <button
                              type="button"
                              disabled={page <= 1}
                              onClick={() => setPage((p) => Math.max(1, p - 1))}
                              className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-2 text-sm text-[var(--exo-text-body)] disabled:opacity-40 hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer disabled:cursor-not-allowed"
                            >
                              صفحه قبل
                            </button>
                            <span className="px-3 text-sm text-[var(--exo-text-muted)] tabular-nums">
                              صفحه {toPersianDigits(page)} از{' '}
                              {toPersianDigits(catalog.pagination.totalPages)}
                            </span>
                            <button
                              type="button"
                              disabled={page >= catalog.pagination.totalPages}
                              onClick={() =>
                                setPage((p) => Math.min(catalog.pagination.totalPages, p + 1))
                              }
                              className="rounded-xl border border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-2 text-sm text-[var(--exo-text-body)] disabled:opacity-40 hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer disabled:cursor-not-allowed"
                            >
                              صفحه بعد
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <Footer
        lastSyncedAt={catalog?.lastSyncedAt ?? null}
        onSelectCategory={(cat) => handleHeaderFilterSelect({ category: cat })}
        onOpenConsultation={() => setConsultOpen(true)}
        onNavigateAccount={() => navigateTo('/account')}
        onNavigateTrackOrder={() => navigateTo('/track-order')}
        onNavigatePath={navigateTo}
        storeContact={siteSettings.storeContact}
      />

      <ConsultationModal
        isOpen={consultOpen}
        onClose={() => setConsultOpen(false)}
        storeContact={siteSettings.storeContact}
      />
      <OrderInquiryModal
        product={inquiryProduct}
        onClose={() => setInquiryProduct(null)}
        storeContact={siteSettings.storeContact}
      />
      <CartDrawer
        isOpen={cartOpen}
        items={cartItems}
        checkoutSettings={siteSettings.checkoutSettings}
        onClose={() => setCartOpen(false)}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveCartItem}
        onNavigateProduct={(slug) => navigateTo(`/product/${encodeURIComponent(slug)}`)}
        onProceedToCheckout={() => navigateTo('/checkout')}
      />
    </div>
  );
}
