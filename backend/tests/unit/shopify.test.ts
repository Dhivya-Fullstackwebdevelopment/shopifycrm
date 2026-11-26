import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapShopifyOrder } from '../../src/modules/shopify/mapper';
import { ShopifyClient, ShopifyError } from '../../src/modules/shopify/client';
import { decrypt, encrypt } from '../../src/lib/crypto';
import { toCsv } from '../../src/utils/csv';

export const sampleOrder = (over: any = {}) => ({
  id: 820982911946154500, name: '#1001', order_number: 1001, created_at: '2025-02-01T10:00:00Z', updated_at: '2025-02-01T10:05:00Z', currency: 'INR',
  email: 'Buyer@Example.com', subtotal_price: '2998.00', total_discounts: '0.00', total_tax: '150.00', total_price: '3148.00',
  total_shipping_price_set: { shop_money: { amount: '0.00' } }, financial_status: 'paid', fulfillment_status: null, tags: 'vip, gift',
  customer: { id: 115310627314723950, first_name: 'Asha', last_name: 'Raman', email: 'buyer@example.com' },
  shipping_address: { name: 'Asha Raman', address1: '1 MG Road', city: 'Salem', province: 'Tamil Nadu', zip: '636001', country: 'India' },
  line_items: [{ id: 1, product_id: 11, variant_id: 22, title: 'Cotton Kurta', variant_title: 'M', sku: 'KUR-001', quantity: 2, price: '1499.00', total_discount: '0.00' }], ...over,
});

describe('Shopify order mapping', () => {
  it('maps ids, totals, statuses and customer', () => {
    const m = mapShopifyOrder(sampleOrder());
    expect(m.shopifyOrderId).toBe('820982911946154500'); expect(m.orderNumber).toBe('#1001'); expect(m.total).toBe(3148);
    expect(m.paymentStatus).toBe('PAID'); expect(m.fulfillmentStatus).toBe('UNFULFILLED'); expect(m.status).toBe('OPEN');
    expect(m.customer).toMatchObject({ name: 'Asha Raman', email: 'buyer@example.com', shopifyCustomerId: '115310627314723950' });
    expect(m.items[0]).toMatchObject({ shopifyVariantId: '22', quantity: 2, total: 2998 }); expect(m.tags).toEqual(['vip', 'gift']);
  });
  it('maps cancellation and partial fulfilment', () => {
    expect(mapShopifyOrder(sampleOrder({ cancelled_at: '2025-02-02T00:00:00Z' })).status).toBe('CANCELLED');
    expect(mapShopifyOrder(sampleOrder({ fulfillment_status: 'partial' })).fulfillmentStatus).toBe('PARTIAL');
  });
  it('survives guest orders without a customer', () => expect(mapShopifyOrder(sampleOrder({ customer: null })).customer.name).toBe('Asha Raman'));
});

describe('Shopify client resilience', () => {
  afterEach(() => vi.restoreAllMocks());
  const res = (status: number, body: any = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
  it('retries on 429 honouring Retry-After, then succeeds', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(429, {}, { 'Retry-After': '0' })).mockResolvedValueOnce(res(200, { shop: { id: 1 } }));
    const r = await new ShopifyClient('x.myshopify.com', 't').request('GET', '/shop.json');
    expect(r.data.shop.id).toBe(1); expect(f).toHaveBeenCalledTimes(2);
  });
  it('maps 422 validation errors to ShopifyError and does not retry', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(res(422, { errors: { line_items: ['required'] } }));
    await expect(new ShopifyClient('x.myshopify.com', 't').request('POST', '/orders.json', { body: {} })).rejects.toBeInstanceOf(ShopifyError);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('gives up after max retries on network failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNRESET'));
    await expect(new ShopifyClient('x.myshopify.com', 't', 0).request('GET', '/shop.json')).rejects.toMatchObject({ status: 502 });
  });
  it('follows Link-header pagination', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(200, { orders: [{ id: 1 }] }, { link: '<https://x.myshopify.com/admin/api/2024-10/orders.json?page_info=abc>; rel="next"' })).mockResolvedValueOnce(res(200, { orders: [{ id: 2 }] }));
    const seen: number[] = [];
    for await (const page of new ShopifyClient('x.myshopify.com', 't').paginate('/orders.json', 'orders')) seen.push(...page.map((o: any) => o.id));
    expect(seen).toEqual([1, 2]);
  });
});

describe('security helpers', () => {
  it('encrypts tokens reversibly and non-deterministically', () => {
    const a = encrypt('shpat_secret'), b = encrypt('shpat_secret');
    expect(a).not.toContain('shpat'); expect(a).not.toEqual(b); expect(decrypt(a)).toBe('shpat_secret');
  });
  it('neutralises CSV formula injection', () => expect(toCsv([{ a: '=HYPERLINK("x")', b: '-5' }], ['a', 'b'])).toContain("'=HYPERLINK"));
});
