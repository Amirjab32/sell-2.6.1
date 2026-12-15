export type StockStatus = 'in_stock' | 'out_of_stock' | 'call';

export type CatalogSort = 'in_stock_first' | 'cheapest' | 'expensive' | 'newest';

export interface ProductSpec {
  label: string;
  value: string;
  group?: string;
}

export interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: string;
  image_url: string;
  gallery_images: string[];
  specs: ProductSpec[];
  description: string;
  seo_title: string;
  seo_description: string;
  image_alt: string;
  price_toman: number;
  stock_status: StockStatus;
  warranty: string;
  is_featured: boolean;
  updated_at: string;
  created_at: string;
}

export interface AdminProductImage {
  id: string;
  product_id: string;
  mime_type: string;
  alt_text: string;
  sort_order: number;
  url: string;
  created_at: string;
}

export interface AdminProduct extends PublicProduct {
  is_visible: boolean;
  digikala_synced_at: string;
  has_digikala_source: boolean;
  dkp_id: string | null;
}

export type AdminProductFilter = 'all' | 'featured' | 'no_gallery' | 'no_seo' | 'hidden';

export interface AdminProductsResponse {
  items: AdminProduct[];
  counts: {
    all: number;
    featured: number;
    no_gallery: number;
    no_seo: number;
    hidden: number;
  };
}

export interface FeaturedSectionSettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  limit: number;
}

export interface StoreContactSettings {
  phone: string;
  workingHours: string;
  address: string;
  telegramUrl: string;
  whatsappUrl: string;
  consultationNote: string;
}

export interface CheckoutSettings {
  shippingCostToman: number;
  freeShippingThresholdToman: number;
}

export interface SiteSettings {
  featuredSection: FeaturedSectionSettings;
  storeContact: StoreContactSettings;
  checkoutSettings: CheckoutSettings;
}

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  brand: string;
  category: string;
  image_url: string;
  price_toman: number;
  quantity: number;
}

export interface CustomerProfile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  has_password?: boolean;
}

export interface CustomerAddress {
  id: string;
  customer_id: string;
  title: string;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'packing'
  | 'shipped'
  | 'failed'
  | 'cancelled';

export interface OrderItemSnapshot {
  productId: string;
  slug: string;
  name: string;
  brand: string;
  image_url: string;
  unitPriceToman: number;
  quantity: number;
  lineTotalToman: number;
}

export interface OrderRecord {
  id: string;
  order_code: string;
  customer_email: string;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  notes: string;
  items: OrderItemSnapshot[];
  subtotal_toman: number;
  shipping_toman: number;
  total_toman: number;
  status: OrderStatus;
  gateway_provider: 'zarinpal' | 'mock';
  ref_id: string;
  shipping_tracking_code: string;
  paid_at: string | null;
  created_at: string;
  updated_at?: string;
}

export type AdminOrderFilter =
  | 'all'
  | 'paid'
  | 'packing'
  | 'shipped'
  | 'pending_payment'
  | 'failed'
  | 'cancelled';

export interface AdminOrdersCounts {
  all: number;
  paid: number;
  packing: number;
  shipped: number;
  pending_payment: number;
  failed: number;
  cancelled: number;
}

export interface AdminOrdersResponse {
  items: OrderRecord[];
  counts: AdminOrdersCounts;
}

export interface PublicTrackedOrder {
  order_code: string;
  status: OrderStatus;
  recipient_name: string;
  province: string;
  city: string;
  items: OrderItemSnapshot[];
  subtotal_toman: number;
  shipping_toman: number;
  total_toman: number;
  gateway_provider: 'zarinpal' | 'mock';
  ref_id: string;
  shipping_tracking_code: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SyncLogEntry {
  id: string;
  synced_at: string;
  source_count: number;
  upserted_count: number;
  deleted_count: number;
  status: string;
  message: string;
}

export interface AdminSyncLogsResponse {
  lastSuccessfulSyncAt: string | null;
  lastSync: SyncLogEntry | null;
  logs: SyncLogEntry[];
}

export interface CatalogFacet {
  name: string;
  count: number;
}

export interface CatalogResponse {
  items: PublicProduct[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  facets: {
    categories: CatalogFacet[];
    brands: CatalogFacet[];
    minPrice: number;
    maxPrice: number;
  };
  totalCatalogCount: number;
  lastSyncedAt: string | null;
  environment: string;
  siteSettings?: SiteSettings;
}

export interface ProductDetailResponse {
  item: PublicProduct;
  related: PublicProduct[];
  lastSyncedAt: string | null;
  siteSettings?: SiteSettings;
}

export interface HealthResponse {
  ok: boolean;
  availableCount: number;
  totalVisibleCount: number;
  lastSyncedAt: string | null;
  environment: string;
}

export type BannerTargetType = 'none' | 'category' | 'brand' | 'search' | 'product' | 'url';

export interface PublicBanner {
  id: string;
  title: string;
  image_url: string;
  target_type: BannerTargetType;
  target_value: string;
  sort_order: number;
}

export interface AdminBanner extends PublicBanner {
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
