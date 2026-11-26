import { OrderSource, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { MappedOrder, mapShopifyOrder } from './mapper';

export interface UpsertResult { orderId: string; created: boolean; skippedStale: boolean }

/**
 * Idempotent upsert of a Shopify order into PostgreSQL, keyed by (storeId, shopifyOrderId).
 * - Runs in one transaction: customer, addresses, order and items stay consistent.
 * - Stale protection: if the stored shopifyUpdatedAt is newer than the payload, the payload is ignored,
 *   so out-of-order webhook deliveries cannot overwrite fresher data.
 * - Existing `source` is preserved (an order created from the CRM stays CRM even when its webhook arrives);
 *   pass forceSource to set it explicitly.
 */
export async function upsertShopifyOrder(storeId: string, payload: any, opts: { forceSource?: OrderSource; idempotencyKey?: string | null } = {}): Promise<UpsertResult> {
  const m: MappedOrder = mapShopifyOrder(payload);
  return prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({ where: { storeId_shopifyOrderId: { storeId, shopifyOrderId: m.shopifyOrderId } } });
    if (existing?.shopifyUpdatedAt && m.shopifyUpdatedAt && existing.shopifyUpdatedAt > m.shopifyUpdatedAt)
      return { orderId: existing.id, created: false, skippedStale: true };

    // customer: match by Shopify id, then email
    let customerId: string | null = null;
    const c = m.customer;
    if (c.shopifyCustomerId || c.email) {
      const found = await tx.customer.findFirst({ where: { OR: [ ...(c.shopifyCustomerId ? [{ storeId, shopifyCustomerId: c.shopifyCustomerId }] : []), ...(c.email ? [{ email: c.email }] : []) ] } });
      if (found) {
        customerId = found.id;
        await tx.customer.update({ where: { id: found.id }, data: { shopifyCustomerId: found.shopifyCustomerId ?? c.shopifyCustomerId, storeId: found.storeId ?? storeId, phone: found.phone ?? c.phone, deletedAt: null, deletedBy: null } });
      } else {
        customerId = (await tx.customer.create({ data: { storeId, shopifyCustomerId: c.shopifyCustomerId, name: c.name, email: c.email, phone: c.phone } })).id;
      }
    }

    const variantIds = m.items.map((i) => i.shopifyVariantId).filter(Boolean) as string[];
    const variants = variantIds.length ? await tx.productVariant.findMany({ where: { shopifyVariantId: { in: variantIds }, product: { storeId } }, select: { id: true, productId: true, shopifyVariantId: true } }) : [];
    const vmap = new Map(variants.map((v) => [v.shopifyVariantId!, v]));
    const items = m.items.map((i) => ({ ...i, productId: vmap.get(i.shopifyVariantId ?? '')?.productId ?? null, variantId: vmap.get(i.shopifyVariantId ?? '')?.id ?? null }));

    const base = {
      shopifyUpdatedAt: m.shopifyUpdatedAt, orderNumber: m.orderNumber, customerId, customerName: c.name, customerEmail: c.email, customerPhone: c.phone,
      orderDate: m.orderDate, currency: m.currency, subtotal: m.subtotal, discount: m.discount, tax: m.tax, shipping: m.shipping, total: m.total,
      status: m.status, paymentStatus: m.paymentStatus, fulfillmentStatus: m.fulfillmentStatus, cancelledAt: m.cancelledAt, tags: m.tags,
    };
    const mkAddr = async (a: MappedOrder['shippingAddress'], prevId?: string | null) => {
      if (!a) return prevId ?? null;
      if (prevId) { await tx.address.update({ where: { id: prevId }, data: a }); return prevId; }
      return (await tx.address.create({ data: { ...a, customerId } })).id;
    };
    const shippingAddressId = await mkAddr(m.shippingAddress, existing?.shippingAddressId);
    const billingAddressId = await mkAddr(m.billingAddress, existing?.billingAddressId);
    const itemRows = items.map((i) => ({ shopifyLineItemId: i.shopifyLineItemId, shopifyProductId: i.shopifyProductId, shopifyVariantId: i.shopifyVariantId, productId: i.productId, variantId: i.variantId, productName: i.productName, variantTitle: i.variantTitle, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, total: i.total }));

    if (existing) {
      await tx.orderItem.deleteMany({ where: { orderId: existing.id } });
      await tx.order.update({ where: { id: existing.id }, data: { ...base, shippingAddressId, billingAddressId, deletedAt: existing.deletedAt, source: opts.forceSource ?? existing.source, notes: existing.notes ?? m.notes, items: { create: itemRows } } });
      return { orderId: existing.id, created: false, skippedStale: false };
    }
    const created = await tx.order.create({ data: { ...base, storeId, storeKey: storeId, shopifyOrderId: m.shopifyOrderId, shippingAddressId, billingAddressId, source: opts.forceSource ?? 'SHOPIFY', notes: m.notes, idempotencyKey: opts.idempotencyKey ?? null, items: { create: itemRows } } });
    return { orderId: created.id, created: true, skippedStale: false };
  }, { timeout: 20000 });
}

export type { Prisma };
