import { ChevronDown, ChevronLeft, Menu, Moon, Phone, Search, ShoppingCart, Sun, Truck, User, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SITE_SETTINGS,
  MEGA_MENU_CATEGORIES,
  STORE_CONTACT,
  type MegaMenuCategory,
} from '../lib/categories';
import { formatToman, getStockMeta, toPersianDigits } from '../lib/format';
import type { CatalogResponse, PublicProduct, StoreContactSettings } from '../types/catalog';
import { ProductImage } from './ProductImage';

interface HeaderProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  searchQuery: string;
  selectedCategory: string;
  onSearchChange: (value: string) => void;
  onSubmitSearch: (value: string) => void;
  onSelectFilter: (opts: { category?: string; brand?: string; q?: string }) => void;
  onNavigateHome: () => void;
  onNavigateProduct: (slug: string) => void;
  onOpenConsultation: () => void;
  cartCount?: number;
  onOpenCart?: () => void;
  customerLoggedIn?: boolean;
  onNavigateOrders?: () => void;
  onNavigateAccount?: () => void;
  onNavigateTrackOrder?: () => void;
  storeContact?: StoreContactSettings;
}

export function Header({
  theme,
  onToggleTheme,
  searchQuery,
  selectedCategory,
  onSearchChange,
  onSubmitSearch,
  onSelectFilter,
  onNavigateHome,
  onNavigateProduct,
  onOpenConsultation,
  cartCount = 0,
  onOpenCart,
  customerLoggedIn = false,
  onNavigateOrders,
  onNavigateAccount,
  onNavigateTrackOrder,
  storeContact = DEFAULT_SITE_SETTINGS.storeContact,
}: HeaderProps) {
  const [megaOpen, setMegaOpen] = useState(false);
  const [hoveredCatId, setHoveredCatId] = useState<string>(MEGA_MENU_CATEGORIES[0]?.id ?? 'laptops');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Instant search dropdown state
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [instantLoading, setInstantLoading] = useState(false);
  const [instantResults, setInstantResults] = useState<PublicProduct[]>([]);

  const navContainerRef = useRef<HTMLDivElement | null>(null);
  const desktopSearchRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchRef = useRef<HTMLDivElement | null>(null);

  const activeCategory: MegaMenuCategory | undefined =
    MEGA_MENU_CATEGORIES.find((c) => c.id === hoveredCatId) ?? MEGA_MENU_CATEGORIES[0];

  // Close mega-menu and search dropdown on outside click or Escape
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (navContainerRef.current && !navContainerRef.current.contains(target)) {
        setMegaOpen(false);
      }
      const inDesktopSearch = desktopSearchRef.current?.contains(target);
      const inMobileSearch = mobileSearchRef.current?.contains(target);
      if (!inDesktopSearch && !inMobileSearch) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMegaOpen(false);
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Fetch instant search results as user types
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setInstantResults([]);
      setInstantLoading(false);
      return;
    }

    const controller = new AbortController();
    setInstantLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/catalog?q=${encodeURIComponent(trimmed)}&limit=6&sort=in_stock_first`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as CatalogResponse;
          setInstantResults(data.items);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setInstantResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setInstantLoading(false);
        }
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const handleCategoryAction = (opts: { category?: string; brand?: string; q?: string }) => {
    setMegaOpen(false);
    setMobileMenuOpen(false);
    setDropdownOpen(false);
    onSelectFilter(opts);
  };

  const handlePickInstantProduct = (slug: string) => {
    setDropdownOpen(false);
    onNavigateProduct(slug);
  };

  const handleSearchFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDropdownOpen(false);
    onSubmitSearch(searchQuery.trim());
  };

  const renderInstantDropdown = () => {
    const trimmed = searchQuery.trim();
    if (!dropdownOpen || trimmed.length < 2) return null;

    return (
      <div
        role="listbox"
        aria-label="نتایج فوری جستجو"
        className="absolute inset-x-0 top-full mt-1.5 z-50 rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-xl overflow-hidden text-[var(--exo-text-primary)]"
      >
        {instantLoading ? (
          <div className="p-3 space-y-2.5">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-3 animate-pulse">
                <div className="w-11 h-11 rounded-lg bg-[var(--exo-surface-2)] shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-3/4 rounded bg-[var(--exo-surface-2)]" />
                  <div className="h-3 w-1/3 rounded bg-[var(--exo-surface-2)]" />
                </div>
              </div>
            ))}
          </div>
        ) : instantResults.length === 0 ? (
          <div className="px-4 py-4 text-xs text-[var(--exo-text-muted)] text-center">
            کالایی با عبارت «{trimmed}» یافت نشد.
          </div>
        ) : (
          <div className="divide-y divide-[var(--exo-divider)] max-h-80 overflow-y-auto mini-scrollbar overscroll-contain">
            {instantResults.map((item) => {
              const stock = getStockMeta(item.stock_status);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  onClick={() => handlePickInstantProduct(item.slug)}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 text-right hover:bg-[var(--exo-surface-2)] transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-lg border border-[var(--exo-border)] bg-[var(--exo-image-bg)] p-1 shrink-0 flex items-center justify-center overflow-hidden">
                    <ProductImage
                      src={item.image_url}
                      alt={item.image_alt || item.name}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div
                      dir="auto"
                      title={item.name}
                      className="text-xs sm:text-sm font-medium text-[var(--exo-text-primary)] truncate"
                    >
                      {item.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--exo-text-muted)]">
                      {item.brand && <span>{item.brand}</span>}
                      {item.brand && <span aria-hidden="true">·</span>}
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          item.stock_status === 'in_stock'
                            ? 'text-[var(--exo-accent-text)]'
                            : item.stock_status === 'call'
                              ? 'text-[var(--exo-amber-text)]'
                              : 'text-[var(--exo-text-muted)]'
                        }
                      >
                        {stock.label}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-left text-xs sm:text-sm font-bold text-[var(--exo-text-primary)] tabular-nums whitespace-nowrap">
                    {item.stock_status === 'out_of_stock'
                      ? 'ناموجود'
                      : formatToman(item.price_toman)}
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                onSubmitSearch(trimmed);
              }}
              className="w-full px-4 py-2.5 text-xs font-semibold text-[var(--exo-accent-text)] bg-[var(--exo-surface-2)] hover:bg-[var(--exo-accent-soft)] transition-colors flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>مشاهده همه نتایج برای «{trimmed}»</span>
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <header className="relative z-40">
      {/* Slim Neutral Charcoal Top Strip */}
      <div className="bg-[#0B0F17] text-slate-300 text-[11px] sm:text-xs border-b border-white/5">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-1.5 flex items-center justify-center sm:justify-between gap-4">
          <span className="truncate">
            تضمین اصالت کالا و گارانتی معتبر · مشاوره تخصصی اسمبل و خرید قطعات سخت‌افزار
          </span>
          <div className="hidden sm:flex items-center gap-4 shrink-0">
            {onNavigateTrackOrder && (
              <button
                type="button"
                onClick={onNavigateTrackOrder}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-emerald-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>پیگیری سفارش</span>
              </button>
            )}
            {storeContact.workingHours && (
              <span className="text-slate-400 tabular-nums whitespace-nowrap">
                پاسخ‌گویی: {storeContact.workingHours}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Row 1: Modern Dark-Charcoal (#111827) Sticky Header Bar */}
      <div className="sticky top-0 z-40 bg-[#111827] text-slate-100 border-b border-[#1F2937] shadow-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-6">
          {/* Right: Mobile menu toggle + Minimal bespoke logo */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'بستن منوی دسته‌بندی‌ها' : 'باز کردن منوی دسته‌بندی‌ها'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  setDropdownOpen(false);
                  onNavigateHome();
                }
              }}
              className="flex items-center gap-2.5 text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#059669] text-white shrink-0 shadow-[0_0_16px_rgba(16,185,129,0.28)]">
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
            </a>
          </div>

          {/* Center: Wide Desktop Live Search with Instant Results Dropdown */}
          <div ref={desktopSearchRef} className="flex-1 max-w-2xl hidden md:block relative">
            <form onSubmit={handleSearchFormSubmit}>
              <label htmlFor="header-search-input" className="sr-only">
                جستجو در محصولات سخت‌افزاری
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="header-search-input"
                  type="search"
                  autoComplete="off"
                  value={searchQuery}
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    onSearchChange(e.target.value);
                    setDropdownOpen(true);
                  }}
                  placeholder="جستجوی کارت گرافیک، لپ‌تاپ، مانیتور، پردازنده یا برند..."
                  className="w-full rounded-xl bg-[#1B2434] border border-[#2B374B] pr-10 pl-9 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:bg-[#0F172A] focus:border-emerald-500 focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange('');
                      setInstantResults([]);
                    }}
                    aria-label="پاک کردن عبارت جستجو"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>
            {renderInstantDropdown()}
          </div>

          {/* Left: Theme Toggle + Orders + Cart + Consultation Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title="حالت روز / حالت شب گیمینگ"
              aria-label={
                theme === 'dark'
                  ? 'تغییر به حالت روز ملایم'
                  : 'تغییر به حالت شب گیمینگ'
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#283448] bg-[#1B2434] text-slate-200 hover:border-emerald-500/70 hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {(onNavigateAccount || (customerLoggedIn && onNavigateOrders)) && (
              <button
                type="button"
                onClick={onNavigateAccount ?? onNavigateOrders}
                title={customerLoggedIn ? 'حساب کاربری و سفارش‌ها' : 'ورود / حساب کاربری'}
                aria-label={customerLoggedIn ? 'حساب کاربری و سفارش‌ها' : 'ورود به حساب کاربری'}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#283448] bg-[#1B2434] px-2.5 text-xs font-medium text-slate-200 hover:border-emerald-500/70 hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <User className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span className="hidden lg:inline">
                  {customerLoggedIn ? 'حساب من' : 'حساب کاربری'}
                </span>
              </button>
            )}

            {onOpenCart && (
              <button
                type="button"
                onClick={onOpenCart}
                aria-label={`سبد خرید (${toPersianDigits(cartCount)} کالا)`}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#283448] bg-[#1B2434] px-3 text-xs font-semibold text-slate-100 hover:border-emerald-500/70 hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span className="hidden sm:inline">سبد خرید</span>
                {cartCount > 0 && (
                  <span className="inline-flex min-w-5 h-5 items-center justify-center rounded-md bg-[#059669] px-1.5 text-[11px] font-bold text-white tabular-nums">
                    {toPersianDigits(cartCount)}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenConsultation}
              className="inline-flex items-center gap-2 rounded-xl bg-[#059669] hover:bg-[#047857] dark:bg-[#10B981] dark:hover:bg-[#059669] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">مشاوره خرید</span>
              <span className="sm:hidden">مشاوره</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Search Bar (non-sticky for compact viewport budget) */}
      <div
        ref={mobileSearchRef}
        className="md:hidden px-4 py-2.5 bg-[#161F2E] border-b border-[#253145] relative"
      >
        <form onSubmit={handleSearchFormSubmit}>
          <label htmlFor="mobile-search-input" className="sr-only">
            جستجو در محصولات
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="mobile-search-input"
              type="search"
              autoComplete="off"
              value={searchQuery}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setDropdownOpen(true);
              }}
              placeholder="جستجو در کاتالوگ سخت‌افزار..."
              className="w-full rounded-xl bg-[#1F293B] border border-[#2E3C52] pr-9 pl-8 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:bg-[#0F172A] focus:border-emerald-500 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setInstantResults([]);
                }}
                aria-label="پاک کردن جستجو"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
        <div className="relative">{renderInstantDropdown()}</div>
      </div>

      {/* Row 2: Theme-Aware Category & Mega-Menu Bar */}
      <div
        ref={navContainerRef}
        className="relative bg-[var(--exo-surface)] border-b border-[var(--exo-border)] transition-colors"
        onMouseLeave={() => setMegaOpen(false)}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex items-center gap-3 h-11">
          {/* Desktop Mega-Menu Trigger */}
          <div className="hidden lg:flex items-center shrink-0">
            <button
              type="button"
              aria-expanded={megaOpen}
              onMouseEnter={() => setMegaOpen(true)}
              onClick={() => setMegaOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                megaOpen
                  ? 'text-[var(--exo-accent-text)]'
                  : 'text-[var(--exo-text-primary)] hover:text-[var(--exo-accent-text)]'
              }`}
            >
              <Menu className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              <span>دسته‌بندی کالاها</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--exo-text-muted)] transition-transform duration-150 ${
                  megaOpen ? 'rotate-180 text-[var(--exo-accent)]' : ''
                }`}
                aria-hidden="true"
              />
            </button>
            <span className="mx-3 h-4 w-px bg-[var(--exo-border)]" aria-hidden="true" />
          </div>

          {/* Horizontal Quick Category Strip (1-click access on desktop & mobile) */}
          <nav
            aria-label="دسترسی سریع دسته‌بندی‌ها"
            className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar h-full flex-1"
          >
            <button
              type="button"
              onClick={() => handleCategoryAction({ category: '' })}
              className={`h-full px-2.5 inline-flex items-center text-xs sm:text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                !selectedCategory
                  ? 'border-[var(--exo-accent)] text-[var(--exo-accent-text)] font-semibold'
                  : 'border-transparent text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] font-medium'
              }`}
            >
              همه محصولات
            </button>

            {MEGA_MENU_CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat.categoryFilter;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategoryAction({ category: cat.categoryFilter })}
                  className={`h-full px-2.5 inline-flex items-center text-xs sm:text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[var(--exo-accent)] text-[var(--exo-accent-text)] font-semibold'
                      : 'border-transparent text-[var(--exo-text-muted)] hover:text-[var(--exo-text-primary)] font-medium'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Organized Desktop Mega-Menu Panel */}
        {megaOpen && activeCategory && (
          <div className="hidden lg:block absolute inset-x-0 top-full z-50 bg-[var(--exo-surface)] border-b border-[var(--exo-border)] shadow-lg">
            <div className="mx-auto max-w-7xl px-6 py-5 grid grid-cols-12 gap-6">
              {/* Left-aligned in RTL (Right column): Category list */}
              <div className="col-span-3 border-l border-[var(--exo-divider)] pl-4 space-y-1">
                {MEGA_MENU_CATEGORIES.map((cat) => {
                  const isSelected = cat.id === activeCategory.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onMouseEnter={() => setHoveredCatId(cat.id)}
                      onClick={() => handleCategoryAction({ category: cat.categoryFilter })}
                      className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm text-right transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)] font-semibold'
                          : 'text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)]'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <ChevronLeft className="w-4 h-4 opacity-60" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>

              {/* Subcategories */}
              <div className="col-span-5 pr-2">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[var(--exo-text-muted)]">
                    زیرمجموعه‌های {activeCategory.label}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCategoryAction({ category: activeCategory.categoryFilter })
                    }
                    className="text-xs font-semibold text-[var(--exo-accent-text)] hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    مشاهده همه ←
                  </button>
                </div>
                <ul className="space-y-2">
                  {activeCategory.subcategories.map((sub) => (
                    <li key={sub.label}>
                      <button
                        type="button"
                        onClick={() =>
                          handleCategoryAction({
                            category: activeCategory.categoryFilter,
                            q: sub.query,
                          })
                        }
                        className="text-sm text-[var(--exo-text-body)] hover:text-[var(--exo-accent-text)] transition-colors cursor-pointer"
                      >
                        {sub.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Featured Brands */}
              <div className="col-span-4 border-r border-[var(--exo-divider)] pr-6">
                <div className="text-xs font-semibold text-[var(--exo-text-muted)] mb-3">
                  برندهای منتخب در {activeCategory.label}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeCategory.brands.map((brand) => (
                    <button
                      key={brand}
                      type="button"
                      onClick={() =>
                        handleCategoryAction({
                          category: activeCategory.categoryFilter,
                          brand,
                        })
                      }
                      className="rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3.5 py-1.5 text-xs font-medium text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] hover:bg-[var(--exo-surface)] transition-colors cursor-pointer"
                    >
                      {brand}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Category Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-b border-[var(--exo-border)] bg-[var(--exo-surface)] px-4 py-4 space-y-4 shadow-md max-h-[calc(100dvh-7rem)] overflow-y-auto mini-scrollbar overscroll-contain">
          {MEGA_MENU_CATEGORIES.map((cat) => (
            <div key={cat.id} className="border-b border-[var(--exo-divider)] pb-3 last:border-b-0 last:pb-0">
              <button
                type="button"
                onClick={() => handleCategoryAction({ category: cat.categoryFilter })}
                className="w-full flex items-center justify-between text-right text-sm font-bold text-[var(--exo-text-primary)] hover:text-[var(--exo-accent-text)] py-1 cursor-pointer"
              >
                <span>{cat.label}</span>
                <ChevronLeft className="w-4 h-4 text-[var(--exo-text-muted)]" aria-hidden="true" />
              </button>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {cat.subcategories.map((sub) => (
                  <button
                    key={sub.label}
                    type="button"
                    onClick={() =>
                      handleCategoryAction({ category: cat.categoryFilter, q: sub.query })
                    }
                    className="rounded-lg bg-[var(--exo-surface-2)] border border-[var(--exo-border)] px-2.5 py-1 text-xs text-[var(--exo-text-body)] hover:border-[var(--exo-accent)] hover:text-[var(--exo-accent-text)] cursor-pointer"
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </header>
  );
}
