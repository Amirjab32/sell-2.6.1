import { ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import { formatTomanNumber, toPersianDigits } from '../lib/format';
import type { CatalogFacet } from '../types/catalog';

interface FilterSidebarProps {
  categories: CatalogFacet[];
  brands: CatalogFacet[];
  selectedCategory: string;
  selectedBrand: string;
  onlyAvailable: boolean;
  minPriceInput: string;
  maxPriceInput: string;
  appliedMinPrice: string;
  appliedMaxPrice: string;
  totalResults: number;
  hasActiveFilters: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onCategoryChange: (value: string) => void;
  onBrandChange: (value: string) => void;
  onOnlyAvailableChange: (value: boolean) => void;
  onMinPriceChange: (value: string) => void;
  onMaxPriceChange: (value: string) => void;
  onApplyPriceRange: () => void;
  onClearPriceRange: () => void;
  onResetFilters: () => void;
}

interface AccordionSectionProps {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

function AccordionSection({ title, defaultOpen = true, children }: AccordionSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b border-[var(--exo-divider)] last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-semibold text-[var(--exo-text-primary)] hover:bg-[var(--exo-surface-2)] transition-colors cursor-pointer"
      >
        <span>{title}</span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--exo-text-muted)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
}

export function FilterSidebar({
  categories,
  brands,
  selectedCategory,
  selectedBrand,
  onlyAvailable,
  minPriceInput,
  maxPriceInput,
  appliedMinPrice,
  appliedMaxPrice,
  totalResults,
  hasActiveFilters,
  mobileOpen,
  onCloseMobile,
  onCategoryChange,
  onBrandChange,
  onOnlyAvailableChange,
  onMinPriceChange,
  onMaxPriceChange,
  onApplyPriceRange,
  onClearPriceRange,
  onResetFilters,
}: FilterSidebarProps) {
  const hasPriceApplied = Boolean(appliedMinPrice || appliedMaxPrice);

  const filterBody = (
    <div className="divide-y divide-[var(--exo-divider)]">
      {/* Availability Switch */}
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-[var(--exo-text-primary)]">
          فقط کالاهای موجود
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={onlyAvailable}
          aria-label="فقط کالاهای موجود"
          onClick={() => onOnlyAvailableChange(!onlyAvailable)}
          className={`h-6 w-11 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
            onlyAvailable
              ? 'bg-[var(--exo-accent)] justify-start'
              : 'bg-[var(--exo-border)] justify-end'
          }`}
        >
          <span className="h-5 w-5 rounded-full bg-white shadow-sm" />
        </button>
      </div>

      {/* Category Accordion */}
      <AccordionSection title="دسته‌بندی">
        <div className="space-y-1 max-h-56 overflow-y-auto mini-scrollbar overscroll-contain pl-1.5">
          <button
            type="button"
            onClick={() => onCategoryChange('')}
            className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs sm:text-sm text-right transition-colors cursor-pointer ${
              selectedCategory === ''
                ? 'bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)] font-semibold'
                : 'text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)]'
            }`}
          >
            <span>همه دسته‌بندی‌ها</span>
          </button>
          {categories.map((cat) => {
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => onCategoryChange(active ? '' : cat.name)}
                className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm text-right transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)] font-semibold'
                    : 'text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)]'
                }`}
              >
                <span className="truncate">{cat.name}</span>
                <span className="text-xs text-[var(--exo-text-muted)] tabular-nums shrink-0">
                  {toPersianDigits(cat.count)}
                </span>
              </button>
            );
          })}
        </div>
      </AccordionSection>

      {/* Brand Accordion */}
      <AccordionSection title="برند">
        <div className="space-y-1 max-h-56 overflow-y-auto mini-scrollbar overscroll-contain pl-1.5">
          <button
            type="button"
            onClick={() => onBrandChange('')}
            className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs sm:text-sm text-right transition-colors cursor-pointer ${
              selectedBrand === ''
                ? 'bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)] font-semibold'
                : 'text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)]'
            }`}
          >
            <span>همه برندها</span>
          </button>
          {brands.map((brand) => {
            const active = selectedBrand === brand.name;
            return (
              <button
                key={brand.name}
                type="button"
                onClick={() => onBrandChange(active ? '' : brand.name)}
                className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm text-right transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--exo-accent-soft)] text-[var(--exo-accent-text)] font-semibold'
                    : 'text-[var(--exo-text-body)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)]'
                }`}
              >
                <span className="truncate">{brand.name}</span>
                <span className="text-xs text-[var(--exo-text-muted)] tabular-nums shrink-0">
                  {toPersianDigits(brand.count)}
                </span>
              </button>
            );
          })}
        </div>
      </AccordionSection>

      {/* Price Range Accordion */}
      <AccordionSection title="محدوده قیمت (تومان)">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onApplyPriceRange();
          }}
          className="space-y-3"
        >
          <div className="space-y-2">
            <div>
              <label
                htmlFor="sidebar-min-price"
                className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
              >
                از مبلغ
              </label>
              <input
                id="sidebar-min-price"
                type="number"
                min={0}
                inputMode="numeric"
                value={minPriceInput}
                onChange={(e) => onMinPriceChange(e.target.value)}
                placeholder="مثلاً ۱۰۰۰۰۰۰۰"
                className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none tabular-nums transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="sidebar-max-price"
                className="block text-[11px] text-[var(--exo-text-muted)] mb-1"
              >
                تا مبلغ
              </label>
              <input
                id="sidebar-max-price"
                type="number"
                min={0}
                inputMode="numeric"
                value={maxPriceInput}
                onChange={(e) => onMaxPriceChange(e.target.value)}
                placeholder="مثلاً ۱۵۰۰۰۰۰۰۰"
                className="w-full rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface-2)] px-3 py-2 text-xs sm:text-sm text-[var(--exo-text-primary)] placeholder:text-[var(--exo-text-muted)] focus:bg-[var(--exo-surface)] focus:border-[var(--exo-accent)] focus:outline-none tabular-nums transition-colors"
              />
            </div>
          </div>

          {hasPriceApplied && (
            <div className="text-[11px] text-[var(--exo-text-muted)] tabular-nums">
              اعمال‌شده:{' '}
              {appliedMinPrice ? `از ${formatTomanNumber(Number(appliedMinPrice))}` : 'بدون کف'} تا{' '}
              {appliedMaxPrice ? `${formatTomanNumber(Number(appliedMaxPrice))} تومان` : 'بدون سقف'}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-[var(--exo-accent)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer"
            >
              اعمال بازه قیمت
            </button>
            {hasPriceApplied && (
              <button
                type="button"
                onClick={onClearPriceRange}
                className="rounded-lg border border-[var(--exo-border)] bg-[var(--exo-surface)] px-2.5 py-2 text-xs text-[var(--exo-text-body)] hover:text-[var(--exo-text-primary)] hover:border-[var(--exo-accent-border)] transition-colors cursor-pointer"
              >
                حذف
              </button>
            )}
          </div>
        </form>
      </AccordionSection>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Accordion Sidebar */}
      <aside aria-label="فیلترهای محصولات" className="hidden lg:block lg:col-span-3">
        <div className="sticky top-20 rounded-xl bg-[var(--exo-surface)] border border-[var(--exo-border)] shadow-[var(--exo-card-shadow)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--exo-divider)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--exo-text-primary)]">
              <SlidersHorizontal className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
              <span>فیلترها</span>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--exo-accent-text)] hover:opacity-80 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>پاک کردن</span>
              </button>
            )}
          </div>
          {filterBody}
        </div>
      </aside>

      {/* Mobile Slide-Over Filter Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex justify-start"
          role="dialog"
          aria-modal="true"
          aria-label="فیلتر محصولات"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-xs bg-[var(--exo-surface)] border-l border-[var(--exo-border)] h-full flex flex-col shadow-2xl">
            <div className="px-4 py-3.5 border-b border-[var(--exo-border)] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--exo-text-primary)]">
                <SlidersHorizontal className="w-4 h-4 text-[var(--exo-accent)]" aria-hidden="true" />
                <span>فیلتر محصولات</span>
              </div>
              <div className="flex items-center gap-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="text-xs font-medium text-[var(--exo-accent-text)] hover:opacity-80 cursor-pointer"
                  >
                    حذف همه
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="بستن پنل فیلتر"
                  className="rounded-lg p-1.5 text-[var(--exo-text-muted)] hover:bg-[var(--exo-surface-2)] hover:text-[var(--exo-text-primary)] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto mini-scrollbar overscroll-contain">{filterBody}</div>

            <div className="p-4 border-t border-[var(--exo-border)] bg-[var(--exo-surface-2)]">
              <button
                type="button"
                onClick={onCloseMobile}
                className="w-full rounded-xl bg-[var(--exo-accent)] py-2.5 text-sm font-semibold text-white hover:bg-[var(--exo-accent-hover)] transition-colors cursor-pointer tabular-nums"
              >
                مشاهده {toPersianDigits(totalResults)} کالا
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
