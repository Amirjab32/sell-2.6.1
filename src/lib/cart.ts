import type { CartItem, PublicProduct } from '../types/catalog';

export const CART_STORAGE_KEY = 'exo_cart';
export const MAX_ITEM_QUANTITY = 20;

export function readStoredCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: CartItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
      const slug = typeof item.slug === 'string' ? item.slug.trim() : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const price = Math.floor(Number(item.price_toman));
      const qty = Math.floor(Number(item.quantity));
      if (!productId || !name || !Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty < 1) {
        continue;
      }
      result.push({
        productId,
        slug: slug || productId,
        name,
        brand: typeof item.brand === 'string' ? item.brand : '',
        category: typeof item.category === 'string' ? item.category : '',
        image_url: typeof item.image_url === 'string' ? item.image_url : '',
        price_toman: price,
        quantity: Math.min(MAX_ITEM_QUANTITY, qty),
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function writeStoredCart(items: CartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(CART_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function addProductToCartList(
  current: CartItem[],
  product: PublicProduct,
  quantity = 1
): CartItem[] {
  if (product.stock_status !== 'in_stock' || !Number.isFinite(product.price_toman) || product.price_toman <= 0) {
    return current;
  }
  const addQty = Math.max(1, Math.min(MAX_ITEM_QUANTITY, Math.floor(quantity)));
  const idx = current.findIndex((i) => i.productId === product.id);
  if (idx >= 0) {
    return current.map((item, i) =>
      i === idx
        ? {
            ...item,
            slug: product.slug,
            name: product.name,
            brand: product.brand,
            category: product.category,
            image_url: product.image_url,
            price_toman: product.price_toman,
            quantity: Math.min(MAX_ITEM_QUANTITY, item.quantity + addQty),
          }
        : item
    );
  }
  return [
    ...current,
    {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand,
      category: product.category,
      image_url: product.image_url,
      price_toman: product.price_toman,
      quantity: addQty,
    },
  ];
}

export function updateCartItemQuantityList(
  current: CartItem[],
  productId: string,
  quantity: number
): CartItem[] {
  const nextQty = Math.floor(quantity);
  if (nextQty <= 0) {
    return current.filter((item) => item.productId !== productId);
  }
  return current.map((item) =>
    item.productId === productId
      ? { ...item, quantity: Math.min(MAX_ITEM_QUANTITY, nextQty) }
      : item
  );
}

export function getCartSubtotalToman(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.price_toman * item.quantity, 0);
}

export function getCartTotalCount(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}
