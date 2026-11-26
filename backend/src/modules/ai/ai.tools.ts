import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { num } from '../../utils/http';
import { buildWhere } from '../orders/orders.service';
import { orderFilterSchema } from '../orders/orders.schemas';

/**
 * Predefined, read-only tools the model may call. The model supplies arguments only; they are validated by Zod
 * and executed through Prisma/parameterised SQL. No arbitrary SQL is ever generated or run.
 * PII policy: results contain order numbers, amounts and statuses. Customer NAMES appear only in
 * top_customers / inactive_customers (needed to answer). Emails, phones and addresses are never returned.
 */
const filters = orderFilterSchema.omit({ view: true }).partial();
const range = z.object({ from: z.string().optional(), to: z.string().optional() });

export const toolDefs = [
  { name: 'get_order_stats', description: 'Count orders and sum revenue (excluding cancelled) for optional filters/date range.', parameters: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string' }, status: { type: 'string', enum: ['OPEN', 'CLOSED', 'CANCELLED'] }, paymentStatus: { type: 'string', enum: ['PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUNDED', 'VOIDED'] }, fulfillmentStatus: { type: 'string', enum: ['UNFULFILLED', 'PARTIAL', 'FULFILLED'] }, minTotal: { type: 'number' }, maxTotal: { type: 'number' } } } },
  { name: 'list_orders', description: 'List up to 20 matching orders (order number, date, total, statuses; no personal data).', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, status: { type: 'string' }, paymentStatus: { type: 'string' }, fulfillmentStatus: { type: 'string' }, minTotal: { type: 'number' }, maxTotal: { type: 'number' }, limit: { type: 'number' } } } },
  { name: 'top_customers', description: 'Customers ranked by number of orders in range.', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'number' } } } },
  { name: 'top_products', description: 'Best-selling products by revenue in range.', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'number' } } } },
  { name: 'inactive_customers', description: 'Customers whose last order is older than N days.', parameters: { type: 'object', properties: { days: { type: 'number' }, limit: { type: 'number' } }, required: ['days'] } },
  { name: 'orders_needing_attention', description: 'Orders unfulfilled for >3 days, pending payment >3 days, possible duplicates and unusually large amounts.', parameters: { type: 'object', properties: {} } },
] as const;

const d0 = (s?: string) => (s ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s) : new Date('2000-01-01'));
const d1 = (s?: string) => (s ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:59.999Z` : s) : new Date());

export async function attention() {
  const cut = new Date(Date.now() - 3 * 86_400_000);
  const base = { deletedAt: null, archivedAt: null, status: 'OPEN' as const };
  const [unfulfilled, unpaid, dups, big] = await Promise.all([
    prisma.order.findMany({ where: { ...base, fulfillmentStatus: 'UNFULFILLED', orderDate: { lt: cut } }, select: { orderNumber: true, orderDate: true, total: true }, orderBy: { orderDate: 'asc' }, take: 10 }),
    prisma.order.findMany({ where: { ...base, paymentStatus: 'PENDING', orderDate: { lt: cut } }, select: { orderNumber: true, orderDate: true, total: true }, orderBy: { orderDate: 'asc' }, take: 10 }),
    prisma.$queryRaw<{ a: string; b: string; total: number }[]>(Prisma.sql`SELECT a."orderNumber" AS a, b."orderNumber" AS b, a.total::float AS total FROM "Order" a JOIN "Order" b ON a."customerEmail" = b."customerEmail" AND a.total = b.total AND a.id < b.id AND ABS(EXTRACT(EPOCH FROM (a."orderDate" - b."orderDate"))) < 86400 WHERE a."deletedAt" IS NULL AND b."deletedAt" IS NULL AND a."customerEmail" IS NOT NULL ORDER BY a."orderDate" DESC LIMIT 10`),
    prisma.$queryRaw<{ orderNumber: string; total: number }[]>(Prisma.sql`SELECT "orderNumber", total::float AS total FROM "Order" WHERE "deletedAt" IS NULL AND total > (SELECT COALESCE(AVG(total) + 3 * STDDEV_POP(total), 0) FROM "Order" WHERE "deletedAt" IS NULL) ORDER BY total DESC LIMIT 10`),
  ]);
  const m = (o: any) => ({ orderNumber: o.orderNumber, total: num(o.total), ageDays: Math.floor((Date.now() - o.orderDate.getTime()) / 86_400_000) });
  return { unfulfilledOver3Days: unfulfilled.map(m), pendingPaymentOver3Days: unpaid.map(m), possibleDuplicates: dups.map((d) => ({ orders: [d.a, d.b], total: d.total })), unusuallyLargeOrders: big.map((b) => ({ orderNumber: b.orderNumber, total: b.total })) };
}

export async function runTool(name: string, rawArgs: unknown): Promise<unknown> {
  switch (name) {
    case 'get_order_stats': {
      const a = filters.parse(rawArgs ?? {}); const where = await buildWhere({ ...a, view: 'active' });
      const [cnt, sum] = await Promise.all([prisma.order.count({ where }), prisma.order.aggregate({ where: { AND: [where, { status: { not: 'CANCELLED' } }] }, _sum: { total: true } })]);
      return { orderCount: cnt, revenueExcludingCancelled: num(sum._sum.total) };
    }
    case 'list_orders': {
      const a = filters.extend({ limit: z.number().int().min(1).max(20).default(10) }).parse(rawArgs ?? {});
      const rows = await prisma.order.findMany({ where: await buildWhere({ ...a, view: 'active' }), orderBy: { orderDate: 'desc' }, take: a.limit, select: { orderNumber: true, orderDate: true, total: true, currency: true, status: true, paymentStatus: true, fulfillmentStatus: true } });
      return rows.map((r) => ({ ...r, total: num(r.total) }));
    }
    case 'top_customers': {
      const a = range.extend({ limit: z.number().int().min(1).max(10).default(5) }).parse(rawArgs ?? {});
      return prisma.$queryRaw(Prisma.sql`SELECT "customerName" AS name, COUNT(*)::int AS orders, SUM(total)::float AS spent FROM "Order" WHERE "deletedAt" IS NULL AND status <> 'CANCELLED' AND "orderDate" BETWEEN ${d0(a.from)} AND ${d1(a.to)} GROUP BY "customerId", "customerName" ORDER BY orders DESC, spent DESC LIMIT ${a.limit}`);
    }
    case 'top_products': {
      const a = range.extend({ limit: z.number().int().min(1).max(10).default(5) }).parse(rawArgs ?? {});
      return prisma.$queryRaw(Prisma.sql`SELECT i."productName" AS name, SUM(i.quantity)::int AS units, SUM(i.total)::float AS revenue FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" WHERE o."deletedAt" IS NULL AND o.status <> 'CANCELLED' AND o."orderDate" BETWEEN ${d0(a.from)} AND ${d1(a.to)} GROUP BY i."productName" ORDER BY revenue DESC LIMIT ${a.limit}`);
    }
    case 'inactive_customers': {
      const a = z.object({ days: z.number().int().min(1).max(3650), limit: z.number().int().min(1).max(20).default(10) }).parse(rawArgs ?? {});
      const cut = new Date(Date.now() - a.days * 86_400_000);
      return prisma.$queryRaw(Prisma.sql`SELECT c.name, MAX(o."orderDate") AS "lastOrder", COUNT(o.id)::int AS orders FROM "Customer" c JOIN "Order" o ON o."customerId" = c.id AND o."deletedAt" IS NULL WHERE c."deletedAt" IS NULL GROUP BY c.id HAVING MAX(o."orderDate") < ${cut} ORDER BY MAX(o."orderDate") DESC LIMIT ${a.limit}`);
    }
    case 'orders_needing_attention': return attention();
    default: throw new Error(`Unknown tool ${name}`);
  }
}
