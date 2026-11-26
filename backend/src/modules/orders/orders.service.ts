import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError, notFound, num, paginationMeta, round2 } from '../../utils/http';
import { toCsv } from '../../utils/csv';
import { logActivity } from '../activity';
import { createShopifyOrder, getActiveStore, getClient } from '../shopify/shopify.service';
import { upsertShopifyOrder } from '../shopify/orderUpsert';
import { CreateOrderInput, OrderFilters, Selection } from './orders.schemas';

const MAX_FILTER_SELECTION = 10000;
const dayStart = (s: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00.000Z` : s);
const dayEnd = (s: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:59.999Z` : s);

/** Builds the Prisma where clause from filters. All user input is parameterised by Prisma. */
export async function buildWhere(f: Partial<OrderFilters>): Promise<Prisma.OrderWhereInput> {
  const and: Prisma.OrderWhereInput[] = [];
  const view = f.view ?? 'active';
  if (view === 'active') and.push({ deletedAt: null, archivedAt: null });
  else if (view === 'archived') and.push({ deletedAt: null, archivedAt: { not: null } });
  else if (view === 'trash') and.push({ deletedAt: { not: null } });

  if (f.q) {
    const q = f.q;
    and.push({ OR: [
      { orderNumber: { contains: q, mode: 'insensitive' } },
      { customerName: { contains: q, mode: 'insensitive' } },
      { customerEmail: { contains: q, mode: 'insensitive' } },
      { shopifyOrderId: { contains: q } },
      { items: { some: { OR: [{ productName: { contains: q, mode: 'insensitive' } }, { sku: { contains: q, mode: 'insensitive' } }] } } },
    ] });
  }
  if (f.status) and.push({ status: f.status });
  if (f.paymentStatus) and.push({ paymentStatus: f.paymentStatus });
  if (f.fulfillmentStatus) and.push({ fulfillmentStatus: f.fulfillmentStatus });
  if (f.source) and.push({ source: f.source });
  if (f.customerId) and.push({ customerId: f.customerId });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.from) and.push({ orderDate: { gte: dayStart(f.from) } });
  if (f.to) and.push({ orderDate: { lte: dayEnd(f.to) } });
  if (f.minTotal !== undefined) and.push({ total: { gte: f.minTotal } });
  if (f.maxTotal !== undefined) and.push({ total: { lte: f.maxTotal } });
  if (f.city) and.push({ shippingAddress: { city: { contains: f.city, mode: 'insensitive' } } });
  if (f.minItems) {
    const rows = await prisma.$queryRaw<{ orderId: string }[]>(Prisma.sql`SELECT "orderId" FROM "OrderItem" GROUP BY "orderId" HAVING COUNT(*) >= ${f.minItems} LIMIT 20000`);
    and.push({ id: { in: rows.map((r) => r.orderId) } });
  }
  return { AND: and };
}

const listInclude = { items: { select: { id: true, productName: true, sku: true, quantity: true } } } satisfies Prisma.OrderInclude;

export async function listOrders(f: OrderFilters & { page: number; pageSize: number; sortBy: string; sortDir: 'asc' | 'desc' }) {
  const where = await buildWhere(f);
  const orderBy: Prisma.OrderOrderByWithRelationInput[] = [{ [f.sortBy]: f.sortDir } as any, { id: 'asc' }];
  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy, skip: (f.page - 1) * f.pageSize, take: f.pageSize, include: listInclude }),
  ]);
  return { data: rows, meta: paginationMeta(f.page, f.pageSize, total) };
}

export async function getOrder(id: string) {
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true, shippingAddress: true, billingAddress: true, customer: true, store: { select: { shopDomain: true } }, orderNotes: { orderBy: { createdAt: 'desc' }, include: { author: { select: { name: true } } } } } });
  if (!order) throw notFound('Order');
  const [activity, webhooks] = await Promise.all([
    prisma.activityLog.findMany({ where: { orderId: id }, orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { name: true } } } }),
    order.shopifyOrderId ? prisma.webhookEvent.findMany({ where: { shopifyOrderId: order.shopifyOrderId }, orderBy: { receivedAt: 'desc' }, take: 20, select: { id: true, topic: true, status: true, attempts: true, error: true, receivedAt: true, processedAt: true } }) : Promise.resolve([]),
  ]);
  return { ...order, activity, webhooks };
}

const genOrderNumber = () => `CRM-${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString('hex').toUpperCase()}`;

export function computeTotals(input: Pick<CreateOrderInput, 'items' | 'discount' | 'tax' | 'shipping'>) {
  const items = input.items.map((i) => ({ ...i, total: round2(i.quantity * i.unitPrice - i.discount) }));
  if (items.some((i) => i.total < 0)) throw new AppError(400, 'Line discount cannot exceed line amount', 'VALIDATION_ERROR');
  const subtotal = round2(items.reduce((s, i) => s + i.total, 0));
  if (input.discount > subtotal) throw new AppError(400, 'Order discount cannot exceed subtotal', 'VALIDATION_ERROR');
  return { items, subtotal, total: round2(subtotal - input.discount + input.tax + input.shipping) };
}

/**
 * Create order flow
 *  1. idempotency: same key => returns the original order (no second Shopify order, no second row)
 *  2. Shopify connected (and not explicitly disabled): create in Shopify FIRST. If Shopify fails nothing is stored locally.
 *  3. persist from Shopify's response using the same idempotent upsert the webhooks use
 *  4. Shopify not connected: demo/CRM-only order, clearly marked source=CRM with no shopifyOrderId
 */
export async function createOrder(input: CreateOrderInput, userId: string) {
  if (input.idempotencyKey) {
    const dup = await prisma.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (dup) return { order: await getOrder(dup.id), duplicate: true, shopify: !!dup.shopifyOrderId };
  }
  const store = await getActiveStore();
  const push = input.pushToShopify ?? !!store;
  if (push && !store) throw new AppError(409, 'No Shopify store is connected. Connect a store or create a CRM-only order.', 'SHOPIFY_NOT_CONNECTED');

  let customer = input.customerId ? await prisma.customer.findFirst({ where: { id: input.customerId, deletedAt: null } }) : null;
  if (input.customerId && !customer) throw notFound('Customer');
  const cdata = customer ? { name: customer.name, email: customer.email, phone: customer.phone } : { name: input.customer!.name, email: input.customer!.email, phone: input.customer?.phone ?? null };
  const t = computeTotals(input);

  if (push && store) {
    const sh = await createShopifyOrder(store, { input, totals: t, customer: { ...cdata, shopifyCustomerId: customer?.shopifyCustomerId ?? null } });
    const res = await upsertShopifyOrder(store.id, sh, { forceSource: 'CRM', idempotencyKey: input.idempotencyKey ?? null });
    await prisma.order.update({ where: { id: res.orderId }, data: { notes: input.notes ?? undefined } });
    await logActivity({ userId, action: 'order.created', entity: 'order', entityId: res.orderId, orderId: res.orderId, message: 'Order created in CRM and pushed to Shopify' });
    return { order: await getOrder(res.orderId), duplicate: false, shopify: true };
  }

  const orderId = await prisma.$transaction(async (tx) => {
    if (!customer) {
      customer = await tx.customer.findUnique({ where: { email: cdata.email! } });
      customer = customer ? await tx.customer.update({ where: { id: customer.id }, data: { deletedAt: null, deletedBy: null } }) : await tx.customer.create({ data: { name: cdata.name, email: cdata.email, phone: cdata.phone } });
    }
    const ship = input.shippingAddress ? (await tx.address.create({ data: { ...input.shippingAddress, customerId: customer.id } })).id : null;
    const bill = input.billingAddress ? (await tx.address.create({ data: { ...input.billingAddress, customerId: customer.id } })).id : null;
    const o = await tx.order.create({ data: {
      orderNumber: genOrderNumber(), customerId: customer.id, customerName: customer.name, customerEmail: customer.email, customerPhone: customer.phone,
      orderDate: new Date(), currency: input.currency, subtotal: t.subtotal, discount: input.discount, tax: input.tax, shipping: input.shipping, total: t.total,
      paymentStatus: input.paymentStatus, source: 'CRM', notes: input.notes, tags: input.tags, idempotencyKey: input.idempotencyKey,
      shippingAddressId: ship, billingAddressId: bill,
      items: { create: t.items.map((i) => ({ productId: i.productId, variantId: i.variantId, productName: i.productName, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, total: i.total })) },
    } });
    return o.id;
  });
  await logActivity({ userId, action: 'order.created', entity: 'order', entityId: orderId, orderId, message: 'Order created in CRM only (not pushed to Shopify)' });
  return { order: await getOrder(orderId), duplicate: false, shopify: false };
}

export async function updateOrder(id: string, data: any, userId: string) {
  const existing = await prisma.order.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) throw notFound('Order');
  const { shippingAddress, billingAddress, ...rest } = data;
  const upd: Prisma.OrderUpdateInput = { ...rest };
  if (rest.status === 'CANCELLED') upd.cancelledAt = existing.cancelledAt ?? new Date();
  for (const [key, val, prev] of [['shippingAddress', shippingAddress, existing.shippingAddressId], ['billingAddress', billingAddress, existing.billingAddressId]] as const) {
    if (!val) continue;
    upd[key] = prev ? { update: val } : { create: { ...val, customerId: existing.customerId } };
  }
  await prisma.order.update({ where: { id }, data: upd });
  const changed = Object.keys(data).join(', ');
  await logActivity({ userId, action: 'order.updated', entity: 'order', entityId: id, orderId: id, message: `Updated in CRM only: ${changed}` });
  return getOrder(id);
}

export async function resolveIds(sel: Selection, scopeView?: OrderFilters['view']): Promise<string[]> {
  if (sel.ids) return [...new Set(sel.ids)];
  const where = await buildWhere({ ...sel.filter, view: scopeView ?? sel.filter!.view });
  const rows = await prisma.order.findMany({ where, select: { id: true }, take: MAX_FILTER_SELECTION + 1 });
  if (rows.length > MAX_FILTER_SELECTION) throw new AppError(400, `Selection exceeds ${MAX_FILTER_SELECTION} orders. Narrow your filters.`, 'SELECTION_TOO_LARGE');
  return rows.map((r) => r.id);
}
const chunk = <T,>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Runs a per-chunk updateMany inside a transaction per chunk; reports affected/skipped. A failed chunk is reported, not fatal. */
async function bulkApply(ids: string[], where: Prisma.OrderWhereInput, data: Prisma.OrderUpdateManyMutationInput) {
  let affected = 0, failed = 0;
  for (const part of chunk(ids)) {
    try {
      const r = await prisma.$transaction((tx) => tx.order.updateMany({ where: { id: { in: part }, ...where }, data }));
      affected += r.count;
    } catch { failed += part.length; }
  }
  return { requested: ids.length, affected, skipped: ids.length - affected - failed, failed };
}

export async function bulkDelete(sel: Selection, reason: string | undefined, userId: string) {
  const ids = await resolveIds(sel);
  const r = await bulkApply(ids, { deletedAt: null }, { deletedAt: new Date(), deletedBy: userId, deleteReason: reason ?? null });
  await logActivity({ userId, action: 'order.bulk_deleted', entity: 'order', message: `Moved ${r.affected} order(s) to trash (CRM only; Shopify untouched)`, meta: { ...r, reason: reason ?? null } });
  return r;
}
export async function bulkArchive(sel: Selection, userId: string) {
  const r = await bulkApply(await resolveIds(sel), { deletedAt: null, archivedAt: null }, { archivedAt: new Date() });
  await logActivity({ userId, action: 'order.bulk_archived', entity: 'order', message: `Archived ${r.affected} order(s)`, meta: r });
  return r;
}
export async function bulkRestore(sel: Selection, userId: string) {
  const ids = await resolveIds(sel);
  const r = await bulkApply(ids, { OR: [{ deletedAt: { not: null } }, { archivedAt: { not: null } }] }, { deletedAt: null, deletedBy: null, deleteReason: null, archivedAt: null });
  await logActivity({ userId, action: 'order.bulk_restored', entity: 'order', message: `Restored ${r.affected} order(s)`, meta: r });
  return r;
}
export async function bulkPurge(sel: Selection, userId: string) {
  const ids = await resolveIds(sel, 'trash');
  let affected = 0;
  for (const part of chunk(ids)) affected += (await prisma.order.deleteMany({ where: { id: { in: part }, deletedAt: { not: null } } })).count;
  await logActivity({ userId, action: 'order.purged', entity: 'order', message: `Permanently deleted ${affected} order(s) from trash` });
  return { requested: ids.length, affected, skipped: ids.length - affected, failed: 0 };
}
export async function bulkStatus(sel: Selection & { status?: any; paymentStatus?: any; fulfillmentStatus?: any }, userId: string) {
  const data: Prisma.OrderUpdateManyMutationInput = {};
  if (sel.status) { data.status = sel.status; if (sel.status === 'CANCELLED') data.cancelledAt = new Date(); }
  if (sel.paymentStatus) data.paymentStatus = sel.paymentStatus;
  if (sel.fulfillmentStatus) data.fulfillmentStatus = sel.fulfillmentStatus;
  const r = await bulkApply(await resolveIds(sel), { deletedAt: null }, data);
  await logActivity({ userId, action: 'order.bulk_status', entity: 'order', message: `Updated status on ${r.affected} order(s) (CRM only)`, meta: { ...r, ...data } as any });
  return r;
}
export async function bulkTags(sel: Selection & { add: string[]; remove: string[] }, userId: string) {
  const ids = await resolveIds(sel);
  let affected = 0;
  for (const part of chunk(ids, 200)) {
    const rows = await prisma.order.findMany({ where: { id: { in: part }, deletedAt: null }, select: { id: true, tags: true } });
    await prisma.$transaction(rows.map((o) => prisma.order.update({ where: { id: o.id }, data: { tags: [...new Set([...o.tags, ...sel.add])].filter((t) => !sel.remove.includes(t)) } })));
    affected += rows.length;
  }
  await logActivity({ userId, action: 'order.bulk_tags', entity: 'order', message: `Updated tags on ${affected} order(s)` });
  return { requested: ids.length, affected, skipped: ids.length - affected, failed: 0 };
}

export const EXPORT_COLUMNS = ['orderNumber', 'shopifyOrderId', 'orderDate', 'customerName', 'customerEmail', 'products', 'currency', 'subtotal', 'discount', 'tax', 'shipping', 'total', 'status', 'paymentStatus', 'fulfillmentStatus', 'source', 'tags', 'notes'];
export async function exportOrdersCsv(sel: Selection | { filter: Partial<OrderFilters> }) {
  const where: Prisma.OrderWhereInput = 'ids' in sel && sel.ids ? { id: { in: sel.ids } } : await buildWhere((sel as any).filter ?? {});
  const rows = await prisma.order.findMany({ where, orderBy: { orderDate: 'desc' }, take: MAX_FILTER_SELECTION, include: { items: true } });
  return toCsv(rows.map((o) => ({ ...o, orderDate: o.orderDate.toISOString(), products: o.items.map((i) => `${i.productName} x${i.quantity}`).join('; '), subtotal: num(o.subtotal), discount: num(o.discount), tax: num(o.tax), shipping: num(o.shipping), total: num(o.total), tags: o.tags.join(';') })), EXPORT_COLUMNS);
}

export async function addNote(orderId: string, userId: string, body: string, internal: boolean) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!o) throw notFound('Order');
  const note = await prisma.orderNote.create({ data: { orderId, authorId: userId, body, internal } });
  await logActivity({ userId, action: 'order.note', entity: 'order', entityId: orderId, orderId, message: internal ? 'Added internal remark' : 'Added note' });
  return note;
}

/** Pulls the latest version of one order from Shopify into the CRM (does not change Shopify). */
export async function syncOrderFromShopify(id: string, userId: string) {
  const o = await prisma.order.findUnique({ where: { id } });
  if (!o) throw notFound('Order');
  if (!o.shopifyOrderId || !o.storeId) throw new AppError(400, 'This order is not linked to Shopify', 'NOT_SHOPIFY_ORDER');
  const { client, store } = await getClient(o.storeId);
  const { data } = await client.request('GET', `/orders/${o.shopifyOrderId}.json`, { query: { status: 'any' } });
  const r = await upsertShopifyOrder(store.id, data.order);
  await logActivity({ userId, action: 'order.synced', entity: 'order', entityId: id, orderId: id, message: r.skippedStale ? 'Sync: CRM already up to date' : 'Synced from Shopify' });
  return getOrder(id);
}

/** Cancels the order IN SHOPIFY (explicit, separate from CRM delete), then refreshes the CRM copy. */
export async function cancelInShopify(id: string, userId: string) {
  const o = await prisma.order.findUnique({ where: { id } });
  if (!o) throw notFound('Order');
  if (!o.shopifyOrderId || !o.storeId) throw new AppError(400, 'This order is not linked to Shopify', 'NOT_SHOPIFY_ORDER');
  if (o.status === 'CANCELLED') throw new AppError(409, 'Order is already cancelled', 'ALREADY_CANCELLED');
  const { client, store } = await getClient(o.storeId);
  await client.request('POST', `/orders/${o.shopifyOrderId}/cancel.json`, { body: {} });
  const { data } = await client.request('GET', `/orders/${o.shopifyOrderId}.json`, { query: { status: 'any' } });
  await upsertShopifyOrder(store.id, data.order);
  await logActivity({ userId, action: 'order.shopify_cancelled', entity: 'order', entityId: id, orderId: id, message: 'Cancelled in Shopify' });
  return getOrder(id);
}
