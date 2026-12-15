import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateShippingToman,
  formatToman,
  getOrderStatusMeta,
  getStockMeta,
  toAsciiDigits,
  toPersianDigits,
} from './format';
import { DEFAULT_PRODUCT_PLACEHOLDER_SVG, getProductGallery, getProductImageUrl } from './image';

test('toPersianDigits converts Latin digits to Persian numerals', () => {
  assert.equal(toPersianDigits('98,500,000'), '۹۸,۵۰۰,۰۰۰');
  assert.equal(toPersianDigits(1403), '۱۴۰۳');
});

test('toAsciiDigits normalizes Persian and Arabic numerals to ASCII', () => {
  assert.equal(toAsciiDigits('۰۹۱۲۳۴۵۶۷۸۹'), '09123456789');
  assert.equal(toAsciiDigits('١٢٣٤٥٦'), '123456');
});

test('formatToman formats positive amounts with Persian digits and separators', () => {
  assert.equal(formatToman(98500000), '۹۸,۵۰۰,۰۰۰ تومان');
  assert.equal(formatToman(0), 'تماس بگیرید');
  assert.equal(formatToman(-100), 'تماس بگیرید');
});

test('calculateShippingToman applies fixed cost and free shipping threshold accurately', () => {
  assert.equal(calculateShippingToman(1_000_000, { shippingCostToman: 0, freeShippingThresholdToman: 0 }), 0);
  assert.equal(
    calculateShippingToman(1_000_000, { shippingCostToman: 120_000, freeShippingThresholdToman: 0 }),
    120_000
  );
  assert.equal(
    calculateShippingToman(4_999_000, { shippingCostToman: 120_000, freeShippingThresholdToman: 5_000_000 }),
    120_000
  );
  assert.equal(
    calculateShippingToman(5_000_000, { shippingCostToman: 120_000, freeShippingThresholdToman: 5_000_000 }),
    0
  );
});

test('getStockMeta and getOrderStatusMeta return Persian labels', () => {
  assert.equal(getStockMeta('in_stock').label, 'موجود در انبار');
  assert.equal(getStockMeta('call').label, 'استعلام قیمت و موجودی');
  assert.equal(getStockMeta('out_of_stock').label, 'ناموجود');
  assert.equal(getOrderStatusMeta('paid').label, 'پرداخت موفق');
  assert.equal(getOrderStatusMeta('packing').label, 'در حال بسته‌بندی');
  assert.equal(getOrderStatusMeta('shipped').label, 'ارسال شده');
  assert.equal(getOrderStatusMeta('pending_payment').label, 'در انتظار پرداخت');
  assert.equal(getOrderStatusMeta('failed').label, 'پرداخت ناموفق');
  assert.equal(getOrderStatusMeta('cancelled').label, 'لغو شده');
});

test('getProductImageUrl normalizes valid paths, resolves MEDIA_BASE_URL, and falls back cleanly', () => {
  assert.equal(getProductImageUrl('https://cdn.example.com/gpu.jpg'), 'https://cdn.example.com/gpu.jpg');
  assert.equal(getProductImageUrl('/images/gpu-card.svg'), '/images/gpu-card.svg');
  assert.equal(getProductImageUrl('/api/products/image/img-1'), '/api/products/image/img-1');
  assert.equal(
    getProductImageUrl('/api/products/image/img-1', 'https://media.exotech.ir/'),
    'https://media.exotech.ir/api/products/image/img-1'
  );
  assert.equal(
    getProductImageUrl('/images/gpu-card.svg', 'https://media.exotech.ir/'),
    '/images/gpu-card.svg'
  );
  assert.equal(getProductImageUrl(''), DEFAULT_PRODUCT_PLACEHOLDER_SVG);
  assert.equal(getProductImageUrl('javascript:alert(1)'), DEFAULT_PRODUCT_PLACEHOLDER_SVG);
});

test('getProductGallery deduplicates primary and gallery images', () => {
  const gallery = getProductGallery('/images/a.svg', ['/images/a.svg', '/images/b.svg', '']);
  assert.deepEqual(gallery, ['/images/a.svg', '/images/b.svg']);

  const fallbackGallery = getProductGallery('', []);
  assert.deepEqual(fallbackGallery, [DEFAULT_PRODUCT_PLACEHOLDER_SVG]);
});
