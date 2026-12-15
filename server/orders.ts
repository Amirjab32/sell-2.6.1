import { calculateShippingToman, toAsciiDigits } from '../src/lib/format';
import type {
  CustomerProfile,
  OrderItemSnapshot,
  OrderRecord,
  OrderStatus,
} from '../src/types/catalog';
import { constantTimeEqual } from './auth';
import { normalizeIranMobile, normalizePostalCode } from './customer-auth';
import type { D1DatabaseLike, ServerEnvConfig } from './db-types';
import {
  isZarinpalConfigured,
  requestPaymentGateway,
  verifyZarinpalPayment,
  type PaymentProvider,
} from './payment';
import { ensureCustomerAndOrderSchema } from './schema-compat';
import { resolvePublicOrigin } from './seo';
import { getPublicSiteSettings } from './settings';

interface ProductCheckoutRow {
  id: string;
  slug: string;
  name: string;
  brand: string;
  image_url: string;
  price_toman: number;
  stock_status: string;
  is_visible: number;
}

interface OrderDbRow {
  id: string;
  order_code: string;
  customer_id: string;
  customer_email: string;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  notes: string;
  items_json: string;
  subtotal_toman: number;
  shipping_toman: number;
  total_toman: number;
  status: string;
  gateway_provider: string;
  authority: string;
  ref_id: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ValidatedCheckoutPayload {
  items: Array<{ productId: string; quantity: number }>;
  recipientName: string;
  recipientPhone: string;
  province: string;
  city: string;
  address: string;
  postalCode: string;
  notes: string;
}

function generateId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function generateMockRefId(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100_000_000 + (arr[0] % 900_000_000));
}

function mapOrderRow(row: OrderDbRow): OrderRecord {
  let parsedItems: OrderItemSnapshot[] = [];
  try {
    const raw = JSON.parse(row.items_json) as unknown;
    if (Array.isArray(raw)) {
      parsedItems = raw as OrderItemSnapshot[];
    }
  } catch {
    parsedItems = [];
  }

  const validStatus: OrderStatus =
    row.status === 'paid' ||
    row.status === 'failed' ||
    row.status === 'cancelled' ||
    row.status === 'pending_payment'
      ? row.status
      : 'pending_payment';

  const provider: PaymentProvider = row.gateway_provider === 'zarinpal' ? 'zarinpal' : 'mock';

  return {
    id: row.id,
    order_code: row.order_code,
    customer_email: row.customer_email,
    recipient_name: row.recipient_name,
    recipient_phone: row.recipient_phone,
    province: row.province,
    city: row.city,
    address: row.address,
    postal_code: row.postal_code,
    notes: row.notes || '',
    items: parsedItems,
    subtotal_toman: Number(row.subtotal_toman ?? 0),
    shipping_toman: Number(row.shipping_toman ?? 0),
    total_toman: Number(row.total_toman ?? 0),
    status: validStatus,
    gateway_provider: provider,
    ref_id: row.ref_id || '',
    paid_at: row.paid_at || null,
    created_at: row.created_at,
  };
}

export function validateCheckoutPayload(
  rawBody: unknown
): { ok: true; data: ValidatedCheckoutPayload } | { ok: false; error: string } {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'ساختار اطلاعات سفارش نامعتبر است.' };
  }

  const body = rawBody as Record<string, unknown>;
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return { ok: false, error: 'سبد خرید خالی است.' };
  }
  if (body.items.length > 50) {
    return { ok: false, error: 'تعداد اقلام سفارش بیش از حد مجاز است.' };
  }

  const quantityByProduct = new Map<string, number>();
  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      return { ok: false, error: 'ساختار یکی از اقلام سبد خرید نامعتبر است.' };
    }
    const entry = rawItem as Record<string, unknown>;
    const productId = typeof entry.productId === 'string' ? entry.productId.trim() : '';
    const qtyNum = Number(entry.quantity);
    if (!productId || !Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > 20) {
      return { ok: false, error: 'شناسه یا تعداد یکی از کالاهای سبد خرید نامعتبر است.' };
    }
    const nextQty = (quantityByProduct.get(productId) ?? 0) + qtyNum;
    if (nextQty > 20) {
      return { ok: false, error: 'حداکثر تعداد مجاز برای هر کالا ۲۰ عدد است.' };
    }
    quantityByProduct.set(productId, nextQty);
  }

  const items = Array.from(quantityByProduct.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));

  const recipientObj =
    body.recipient && typeof body.recipient === 'object' && !Array.isArray(body.recipient)
      ? (body.recipient as Record<string, unknown>)
      : body;

  const recipientName =
    typeof recipientObj.recipientName === 'string'
      ? recipientObj.recipientName.trim()
      : typeof recipientObj.full_name === 'string'
        ? recipientObj.full_name.trim()
        : '';
  if (recipientName.length < 2 || recipientName.length > 100) {
    return { ok: false, error: 'نام و نام خانوادگی گیرنده باید حداقل ۲ کاراکتر باشد.' };
  }

  const rawPhone =
    typeof recipientObj.recipientPhone === 'string'
      ? recipientObj.recipientPhone
      : typeof recipientObj.phone === 'string'
        ? recipientObj.phone
        : '';
  const recipientPhone = normalizeIranMobile(rawPhone);
  if (!recipientPhone) {
    return { ok: false, error: 'شماره موبایل معتبر ایرانی (مانند 09123456789) وارد کنید.' };
  }

  const province = typeof recipientObj.province === 'string' ? recipientObj.province.trim().slice(0, 60) : '';
  if (province.length < 2) {
    return { ok: false, error: 'نام استان را وارد کنید.' };
  }

  const city = typeof recipientObj.city === 'string' ? recipientObj.city.trim().slice(0, 60) : '';
  if (city.length < 2) {
    return { ok: false, error: 'نام شهر را وارد کنید.' };
  }

  const address = typeof recipientObj.address === 'string' ? recipientObj.address.trim().slice(0, 400) : '';
  if (address.length < 8) {
    return { ok: false, error: 'نشانی دقیق پستی (حداقل ۸ کاراکتر) را وارد کنید.' };
  }

  const rawPostal =
    typeof recipientObj.postalCode === 'string'
      ? recipientObj.postalCode
      : typeof recipientObj.postal_code === 'string'
        ? recipientObj.postal_code
        : '';
  const postalCode = normalizePostalCode(rawPostal);
  if (!postalCode) {
    return { ok: false, error: 'کد پستی باید دقیقاً ۱۰ رقم بدون خط تیره باشد.' };
  }

  const notes = typeof recipientObj.notes === 'string' ? recipientObj.notes.trim().slice(0, 400) : '';

  return {
    ok: true,
    data: {
      items,
      recipientName,
      recipientPhone,
      province,
      city,
      address,
      postalCode,
      notes,
    },
  };
}

async function generateUniqueOrderCode(db: D1DatabaseLike): Promise<string> {
  const seqRes = await db.prepare('INSERT INTO order_sequences DEFAULT VALUES').run();
  const seqNum = Number(seqRes.meta.last_row_id ?? 0);
  if (seqNum > 0) {
    return `EXO-${10000 + seqNum}`;
  }
  const fallback = Math.floor(10000 + (Date.now() % 89999));
  return `EXO-${fallback}`;
}

export async function createCheckoutOrder(
  db: D1DatabaseLike,
  env: ServerEnvConfig,
  customer: CustomerProfile,
  rawBody: unknown,
  request: Request,
  fetchImpl: typeof fetch = fetch
): Promise<
  | {
      ok: true;
      order: OrderRecord;
      paymentUrl: string;
      authority: string;
    }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  const validated = validateCheckoutPayload(rawBody);
  if (validated.ok === false) {
    return { ok: false, status: 400, error: validated.error };
  }

  const { items, recipientName, recipientPhone, province, city, address, postalCode, notes } =
    validated.data;

  const placeholders = items.map(() => '?').join(', ');
  const productRowsRes = await db
    .prepare(
      `SELECT id, slug, name, brand, image_url, price_toman, stock_status, is_visible
       FROM products
       WHERE id IN (${placeholders})`
    )
    .bind(...items.map((i) => i.productId))
    .all<ProductCheckoutRow>();

  const productsById = new Map<string, ProductCheckoutRow>();
  for (const row of productRowsRes.results) {
    productsById.set(row.id, row);
  }

  const snapshotItems: OrderItemSnapshot[] = [];
  let subtotalToman = 0;

  for (const reqItem of items) {
    const prod = productsById.get(reqItem.productId);
    if (!prod || Number(prod.is_visible) !== 1) {
      return {
        ok: false,
        status: 400,
        error: 'یکی از کالاهای سبد خرید در حال حاضر در فروشگاه موجود یا قابل نمایش نیست.',
      };
    }
    if (prod.stock_status !== 'in_stock') {
      return {
        ok: false,
        status: 400,
        error: `کالای «${prod.name}» در حال حاضر موجود نیست یا نیازمند استعلام تلفنی است.`,
      };
    }
    const unitPrice = Math.floor(Number(prod.price_toman));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return {
        ok: false,
        status: 400,
        error: `قیمت کالای «${prod.name}» برای خرید آنلاین معتبر نیست.`,
      };
    }

    const lineTotal = unitPrice * reqItem.quantity;
    subtotalToman += lineTotal;
    snapshotItems.push({
      productId: prod.id,
      slug: prod.slug,
      name: prod.name,
      brand: prod.brand || '',
      image_url: prod.image_url || '',
      unitPriceToman: unitPrice,
      quantity: reqItem.quantity,
      lineTotalToman: lineTotal,
    });
  }

  const siteSettings = await getPublicSiteSettings(db);
  const shippingToman = calculateShippingToman(subtotalToman, siteSettings.checkoutSettings);
  const totalToman = subtotalToman + shippingToman;

  if (totalToman <= 0) {
    return { ok: false, status: 400, error: 'مبلغ نهایی سفارش معتبر نیست.' };
  }

  const orderId = generateId('ord');
  const orderCode = await generateUniqueOrderCode(db);
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO orders (
        id, order_code, customer_id, customer_email,
        recipient_name, recipient_phone, province, city, address, postal_code, notes,
        items_json, subtotal_toman, shipping_toman, total_toman,
        status, gateway_provider, authority, ref_id, paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'mock', '', '', NULL, ?, ?)`
    )
    .bind(
      orderId,
      orderCode,
      customer.id,
      customer.email,
      recipientName,
      recipientPhone,
      province,
      city,
      address,
      postalCode,
      notes,
      JSON.stringify(snapshotItems),
      subtotalToman,
      shippingToman,
      totalToman,
      nowIso,
      nowIso
    )
    .run();

  // Save latest recipient shipping details to customer's profile for future auto-fill
  await db
    .prepare(
      `UPDATE customers
       SET full_name = ?, phone = ?, province = ?, city = ?, address = ?, postal_code = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(recipientName, recipientPhone, province, city, address, postalCode, nowIso, customer.id)
    .run();

  const origin = resolvePublicOrigin(request, env.PUBLIC_SITE_URL);
  const callbackUrl = `${origin}/api/payment/callback?orderCode=${encodeURIComponent(orderCode)}`;

  const gatewayRes = await requestPaymentGateway(
    env,
    {
      amountToman: totalToman,
      orderCode,
      description: `پرداخت سفارش ${orderCode} در فروشگاه اگزو تک`,
      callbackUrl,
      email: customer.email,
      mobile: recipientPhone,
    },
    fetchImpl
  );

  if (gatewayRes.ok === false) {
    await db
      .prepare("UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), orderId)
      .run();
    return {
      ok: false,
      status: 502,
      error: gatewayRes.error,
    };
  }

  await db
    .prepare('UPDATE orders SET gateway_provider = ?, authority = ?, updated_at = ? WHERE id = ?')
    .bind(gatewayRes.provider, gatewayRes.authority, new Date().toISOString(), orderId)
    .run();

  const savedRow = await db
    .prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
    .bind(orderId)
    .first<OrderDbRow>();

  if (!savedRow) {
    return { ok: false, status: 500, error: 'خطا در بازیابی سفارش ثبت‌شده.' };
  }

  return {
    ok: true,
    order: mapOrderRow(savedRow),
    paymentUrl: gatewayRes.paymentUrl,
    authority: gatewayRes.authority,
  };
}

function buildOrderResultPath(params: {
  status: 'success' | 'failed';
  orderCode?: string;
  refId?: string;
  reason?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('status', params.status);
  if (params.orderCode) qs.set('orderCode', params.orderCode);
  if (params.refId) qs.set('refId', params.refId);
  if (params.reason) qs.set('reason', params.reason);
  return `/order-result?${qs.toString()}`;
}

export async function handleZarinpalCallback(
  db: D1DatabaseLike,
  env: ServerEnvConfig,
  searchParams: URLSearchParams,
  fetchImpl: typeof fetch = fetch
): Promise<{ redirectPath: string }> {
  await ensureCustomerAndOrderSchema(db);

  const orderCode = (searchParams.get('orderCode') ?? '').trim();
  const authority = (searchParams.get('Authority') ?? searchParams.get('authority') ?? '').trim();
  const statusParam = (searchParams.get('Status') ?? searchParams.get('status') ?? '').trim().toUpperCase();

  if (!orderCode) {
    return { redirectPath: buildOrderResultPath({ status: 'failed', reason: 'order_not_found' }) };
  }

  const order = await db
    .prepare('SELECT * FROM orders WHERE order_code = ? LIMIT 1')
    .bind(orderCode)
    .first<OrderDbRow>();

  if (!order) {
    return {
      redirectPath: buildOrderResultPath({ status: 'failed', orderCode, reason: 'order_not_found' }),
    };
  }

  // Prevent duplicate verification on already-paid orders
  if (order.status === 'paid') {
    return {
      redirectPath: buildOrderResultPath({
        status: 'success',
        orderCode: order.order_code,
        refId: order.ref_id,
      }),
    };
  }

  if (statusParam !== 'OK' || !authority) {
    if (order.status === 'pending_payment') {
      await db
        .prepare("UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending_payment'")
        .bind(new Date().toISOString(), order.id)
        .run();
    }
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'cancelled',
      }),
    };
  }

  if (order.gateway_provider !== 'zarinpal' || !isZarinpalConfigured(env)) {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'invalid_gateway',
      }),
    };
  }

  if (!order.authority || !constantTimeEqual(authority, order.authority)) {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'authority_mismatch',
      }),
    };
  }

  if (order.status !== 'pending_payment') {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'invalid_state',
      }),
    };
  }

  // Server-authoritative verification with exact server-stored total_toman
  const verifyRes = await verifyZarinpalPayment(
    env,
    {
      authority: order.authority,
      amountToman: Number(order.total_toman),
    },
    fetchImpl
  );

  const nowIso = new Date().toISOString();

  if (verifyRes.ok === false) {
    await db
      .prepare("UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending_payment'")
      .bind(nowIso, order.id)
      .run();
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'verify_failed',
      }),
    };
  }

  await db
    .prepare(
      `UPDATE orders
       SET status = 'paid', ref_id = ?, paid_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending_payment'`
    )
    .bind(verifyRes.refId, nowIso, nowIso, order.id)
    .run();

  const latest = await db
    .prepare('SELECT status, ref_id FROM orders WHERE id = ? LIMIT 1')
    .bind(order.id)
    .first<{ status: string; ref_id: string }>();

  if (latest?.status !== 'paid') {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'verify_failed',
      }),
    };
  }

  return {
    redirectPath: buildOrderResultPath({
      status: 'success',
      orderCode: order.order_code,
      refId: latest.ref_id || verifyRes.refId,
    }),
  };
}

export async function handleMockPaymentComplete(
  db: D1DatabaseLike,
  env: ServerEnvConfig,
  input: { orderCode?: string; authority?: string; action?: string }
): Promise<{ redirectPath: string }> {
  await ensureCustomerAndOrderSchema(db);

  const orderCode = (input.orderCode ?? '').trim();
  const authority = (input.authority ?? '').trim();
  const action = (input.action ?? '').trim().toLowerCase();

  if (isZarinpalConfigured(env)) {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: orderCode || undefined,
        reason: 'mock_disabled',
      }),
    };
  }

  if (!orderCode || !authority) {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: orderCode || undefined,
        reason: 'invalid_params',
      }),
    };
  }

  const order = await db
    .prepare('SELECT * FROM orders WHERE order_code = ? LIMIT 1')
    .bind(orderCode)
    .first<OrderDbRow>();

  if (!order) {
    return {
      redirectPath: buildOrderResultPath({ status: 'failed', orderCode, reason: 'order_not_found' }),
    };
  }

  if (order.gateway_provider !== 'mock' || !order.authority || !constantTimeEqual(authority, order.authority)) {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'authority_mismatch',
      }),
    };
  }

  // Prevent duplicate verification on already-paid orders
  if (order.status === 'paid') {
    return {
      redirectPath: buildOrderResultPath({
        status: 'success',
        orderCode: order.order_code,
        refId: order.ref_id,
      }),
    };
  }

  if (order.status !== 'pending_payment') {
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'invalid_state',
      }),
    };
  }

  const nowIso = new Date().toISOString();

  if (action !== 'success') {
    await db
      .prepare("UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending_payment'")
      .bind(nowIso, order.id)
      .run();
    return {
      redirectPath: buildOrderResultPath({
        status: 'failed',
        orderCode: order.order_code,
        reason: 'cancelled',
      }),
    };
  }

  const refId = generateMockRefId();
  await db
    .prepare(
      `UPDATE orders
       SET status = 'paid', ref_id = ?, paid_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending_payment'`
    )
    .bind(refId, nowIso, nowIso, order.id)
    .run();

  const latest = await db
    .prepare('SELECT status, ref_id FROM orders WHERE id = ? LIMIT 1')
    .bind(order.id)
    .first<{ status: string; ref_id: string }>();

  return {
    redirectPath: buildOrderResultPath({
      status: 'success',
      orderCode: order.order_code,
      refId: latest?.ref_id || refId,
    }),
  };
}

export async function getMockPaymentInfo(
  db: D1DatabaseLike,
  env: ServerEnvConfig,
  orderCode: string,
  authority: string
): Promise<
  | {
      ok: true;
      info: {
        orderCode: string;
        status: OrderStatus;
        subtotalToman: number;
        shippingToman: number;
        totalToman: number;
        itemsCount: number;
        customerEmail: string;
      };
    }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  if (isZarinpalConfigured(env)) {
    return { ok: false, status: 403, error: 'درگاه آزمایشی غیرفعال است.' };
  }

  const cleanCode = toAsciiDigits(orderCode).trim();
  const cleanAuth = authority.trim();
  if (!cleanCode || !cleanAuth) {
    return { ok: false, status: 400, error: 'پارامترهای تراکنش ناقص است.' };
  }

  const row = await db
    .prepare('SELECT * FROM orders WHERE order_code = ? LIMIT 1')
    .bind(cleanCode)
    .first<OrderDbRow>();

  if (!row || row.gateway_provider !== 'mock' || !row.authority || !constantTimeEqual(cleanAuth, row.authority)) {
    return { ok: false, status: 404, error: 'تراکنش آزمایشی معتبر یافت نشد.' };
  }

  const mapped = mapOrderRow(row);
  const itemsCount = mapped.items.reduce((acc, item) => acc + item.quantity, 0);

  return {
    ok: true,
    info: {
      orderCode: mapped.order_code,
      status: mapped.status,
      subtotalToman: mapped.subtotal_toman,
      shippingToman: mapped.shipping_toman,
      totalToman: mapped.total_toman,
      itemsCount,
      customerEmail: mapped.customer_email,
    },
  };
}

export async function listCustomerOrders(
  db: D1DatabaseLike,
  customerId: string
): Promise<OrderRecord[]> {
  await ensureCustomerAndOrderSchema(db);
  const res = await db
    .prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50')
    .bind(customerId)
    .all<OrderDbRow>();

  return res.results.map(mapOrderRow);
}

export async function getCustomerOrderByCode(
  db: D1DatabaseLike,
  customerId: string,
  orderCode: string
): Promise<OrderRecord | null> {
  await ensureCustomerAndOrderSchema(db);
  const cleanCode = orderCode.trim();
  if (!cleanCode) return null;

  const row = await db
    .prepare('SELECT * FROM orders WHERE customer_id = ? AND order_code = ? LIMIT 1')
    .bind(customerId, cleanCode)
    .first<OrderDbRow>();

  return row ? mapOrderRow(row) : null;
}
