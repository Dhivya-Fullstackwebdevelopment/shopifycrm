import { FulfillmentStatus, OrderStatus, PaymentStatus } from '@prisma/client';

const n = (v: unknown) => (v === undefined || v === null || v === '' ? 0 : Number(v));
const addr = (a: any) => a ? ({ name: a.name ?? ([a.first_name, a.last_name].filter(Boolean).join(' ') || null), line1: a.address1 ?? null, line2: a.address2 ?? null, city: a.city ?? null, province: a.province ?? null, zip: a.zip ?? null, country: a.country ?? null, phone: a.phone ?? null }) : null;

export const mapPayment = (s?: string | null): PaymentStatus => {
  switch (s) {
    case 'paid': return 'PAID';
    case 'partially_paid': return 'PARTIALLY_PAID';
    case 'refunded': case 'partially_refunded': return 'REFUNDED';
    case 'voided': return 'VOIDED';
    default: return 'PENDING'; // pending, authorized, unpaid
  }
};
export const mapFulfillment = (s?: string | null): FulfillmentStatus =>
  s === 'fulfilled' ? 'FULFILLED' : s === 'partial' ? 'PARTIAL' : 'UNFULFILLED';

export interface MappedOrder {
  shopifyOrderId: string; shopifyUpdatedAt: Date | null; orderNumber: string; orderDate: Date; currency: string;
  subtotal: number; discount: number; tax: number; shipping: number; total: number;
  status: OrderStatus; paymentStatus: PaymentStatus; fulfillmentStatus: FulfillmentStatus;
  notes: string | null; tags: string[]; cancelledAt: Date | null;
  customer: { shopifyCustomerId: string | null; name: string; email: string | null; phone: string | null };
  shippingAddress: ReturnType<typeof addr>; billingAddress: ReturnType<typeof addr>;
  items: { shopifyLineItemId: string; shopifyProductId: string | null; shopifyVariantId: string | null; productName: string; variantTitle: string | null; sku: string | null; quantity: number; unitPrice: number; discount: number; total: number }[];
}

/** Pure mapping of a Shopify REST order payload (also what webhooks deliver) to CRM shape. */
export function mapShopifyOrder(o: any): MappedOrder {
  const c = o.customer ?? {};
  const name = [c.first_name, c.last_name].filter(Boolean).join(' ') || o.shipping_address?.name || o.billing_address?.name || o.email || 'Guest customer';
  const items = (o.line_items ?? []).map((li: any) => {
    const qty = n(li.quantity), unit = n(li.price), disc = n(li.total_discount);
    return {
      shopifyLineItemId: String(li.id), shopifyProductId: li.product_id ? String(li.product_id) : null,
      shopifyVariantId: li.variant_id ? String(li.variant_id) : null, productName: li.title ?? li.name ?? 'Item',
      variantTitle: li.variant_title ?? null, sku: li.sku || null, quantity: qty, unitPrice: unit, discount: disc,
      total: Math.round((qty * unit - disc) * 100) / 100,
    };
  });
  return {
    shopifyOrderId: String(o.id),
    shopifyUpdatedAt: o.updated_at ? new Date(o.updated_at) : null,
    orderNumber: String(o.name ?? `#${o.order_number}`),
    orderDate: new Date(o.created_at ?? o.processed_at ?? Date.now()),
    currency: o.currency ?? 'INR',
    subtotal: n(o.subtotal_price), discount: n(o.total_discounts), tax: n(o.total_tax),
    shipping: n(o.total_shipping_price_set?.shop_money?.amount), total: n(o.total_price),
    status: o.cancelled_at ? 'CANCELLED' : o.closed_at ? 'CLOSED' : 'OPEN',
    paymentStatus: mapPayment(o.financial_status), fulfillmentStatus: mapFulfillment(o.fulfillment_status),
    notes: o.note ?? null,
    tags: typeof o.tags === 'string' && o.tags ? o.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
    cancelledAt: o.cancelled_at ? new Date(o.cancelled_at) : null,
    customer: { shopifyCustomerId: c.id ? String(c.id) : null, name, email: (o.email ?? c.email ?? null)?.toLowerCase() ?? null, phone: o.phone ?? c.phone ?? o.shipping_address?.phone ?? null },
    shippingAddress: addr(o.shipping_address), billingAddress: addr(o.billing_address), items,
  };
}
