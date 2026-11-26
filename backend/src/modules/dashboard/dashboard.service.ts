import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { num } from '../../utils/http';

export const rangeSchema = z.object({
  range: z.enum(['today', '7d', '30d', 'month', 'custom']).default('30d'),
  from: z.string().optional(), to: z.string().optional(),
});
export type RangeQuery = z.infer<typeof rangeSchema>;

export function resolveRange(q: Partial<RangeQuery>, now = new Date()) {
  const sod = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const today = sod(now);
  const end = new Date(today.getTime() + 86_400_000 - 1);
  switch (q.range ?? '30d') {
    case 'today': return { from: today, to: end };
    case '7d': return { from: new Date(today.getTime() - 6 * 86_400_000), to: end };
    case 'month': return { from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), to: end };
    case 'custom': {
      const f = q.from ? new Date(q.from) : null, t = q.to ? new Date(q.to) : null;
      if (f && t && !isNaN(+f) && !isNaN(+t)) return { from: sod(f), to: new Date(sod(t).getTime() + 86_400_000 - 1) };
      return { from: new Date(today.getTime() - 29 * 86_400_000), to: end };
    }
    default: return { from: new Date(today.getTime() - 29 * 86_400_000), to: end };
  }
}
const live = (from: Date, to: Date): Prisma.OrderWhereInput => ({ deletedAt: null, archivedAt: null, orderDate: { gte: from, lte: to } });

export async function stats(q: RangeQuery) {
  const { from, to } = resolveRange(q);
  const base = live(from, to);
  const [agg, byStatus, customers, pending, fulfilled, cancelled] = await Promise.all([
    prisma.order.aggregate({ where: { ...base, status: { not: 'CANCELLED' } }, _sum: { total: true }, _count: { _all: true }, _avg: { total: true } }),
    prisma.order.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.customer.count({ where: { deletedAt: null } }),
    prisma.order.count({ where: { ...base, status: 'OPEN', fulfillmentStatus: 'UNFULFILLED' } }),
    prisma.order.count({ where: { ...base, fulfillmentStatus: 'FULFILLED', status: { not: 'CANCELLED' } } }),
    prisma.order.count({ where: { ...base, status: 'CANCELLED' } }),
  ]);
  return {
    range: { from, to },
    totalOrders: byStatus.reduce((s, r) => s + r._count._all, 0), totalRevenue: num(agg._sum.total), averageOrderValue: Math.round(num(agg._avg.total) * 100) / 100,
    pendingOrders: pending, fulfilledOrders: fulfilled, cancelledOrders: cancelled, totalCustomers: customers,
  };
}

function fillDays(rows: { day: Date; revenue: number; orders: number }[], from: Date, to: Date) {
  const m = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), r]));
  const out: { date: string; revenue: number; orders: number }[] = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86_400_000) {
    const k = new Date(t).toISOString().slice(0, 10);
    out.push({ date: k, revenue: m.get(k)?.revenue ?? 0, orders: m.get(k)?.orders ?? 0 });
  }
  return out;
}
export async function series(q: RangeQuery) {
  const { from, to } = resolveRange(q);
  const rows = await prisma.$queryRaw<{ day: Date; revenue: number; orders: number }[]>(Prisma.sql`
    SELECT date_trunc('day', "orderDate")::date AS day,
           COALESCE(SUM(total) FILTER (WHERE status <> 'CANCELLED'), 0)::float AS revenue, COUNT(*)::int AS orders
    FROM "Order" WHERE "deletedAt" IS NULL AND "archivedAt" IS NULL AND "orderDate" BETWEEN ${from} AND ${to}
    GROUP BY 1 ORDER BY 1`);
  return fillDays(rows, new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())), to);
}
export async function statusDistribution(q: RangeQuery) {
  const { from, to } = resolveRange(q);
  const [pay, ful] = await Promise.all([
    prisma.order.groupBy({ by: ['paymentStatus'], where: live(from, to), _count: { _all: true } }),
    prisma.order.groupBy({ by: ['fulfillmentStatus'], where: live(from, to), _count: { _all: true } }),
  ]);
  const st = await prisma.order.groupBy({ by: ['status'], where: live(from, to), _count: { _all: true } });
  return { status: st.map((r) => ({ name: r.status, value: r._count._all })), payment: pay.map((r) => ({ name: r.paymentStatus, value: r._count._all })), fulfillment: ful.map((r) => ({ name: r.fulfillmentStatus, value: r._count._all })) };
}
export async function topProducts(q: RangeQuery, limit = 5) {
  const { from, to } = resolveRange(q);
  return prisma.$queryRaw<{ name: string; quantity: number; revenue: number }[]>(Prisma.sql`
    SELECT i."productName" AS name, SUM(i.quantity)::int AS quantity, SUM(i.total)::float AS revenue
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
    WHERE o."deletedAt" IS NULL AND o."archivedAt" IS NULL AND o.status <> 'CANCELLED' AND o."orderDate" BETWEEN ${from} AND ${to}
    GROUP BY i."productName" ORDER BY revenue DESC LIMIT ${limit}`);
}
export async function recent() {
  const [orders, activity] = await Promise.all([
    prisma.order.findMany({ where: { deletedAt: null }, orderBy: { orderDate: 'desc' }, take: 6, select: { id: true, orderNumber: true, customerName: true, total: true, currency: true, status: true, paymentStatus: true, orderDate: true } }),
    prisma.activityLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { user: { select: { name: true } } } }),
  ]);
  return { orders, activity };
}
