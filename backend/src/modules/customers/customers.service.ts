import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError, notFound, num, paginationMeta } from '../../utils/http';
import { toCsv } from '../../utils/csv';
import { logActivity } from '../activity';

export const customerInput = z.object({
  name: z.string().trim().min(1).max(120), email: z.string().email().toLowerCase().optional().or(z.literal('').transform(() => undefined)),
  phone: z.string().max(30).optional(), notes: z.string().max(2000).optional(), tags: z.array(z.string().max(40)).max(20).default([]),
});
export const customerList = z.object({
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(), sortBy: z.enum(['name', 'createdAt', 'email']).default('createdAt'), sortDir: z.enum(['asc', 'desc']).default('desc'),
  view: z.enum(['active', 'trash']).default('active'),
});

async function withStats(rows: { id: string }[]) {
  const stats = await prisma.order.groupBy({ by: ['customerId'], where: { customerId: { in: rows.map((r) => r.id) }, deletedAt: null, status: { not: 'CANCELLED' } }, _count: { _all: true }, _sum: { total: true }, _max: { orderDate: true } });
  const m = new Map(stats.map((s) => [s.customerId, s]));
  return rows.map((r: any) => ({ ...r, totalOrders: m.get(r.id)?._count._all ?? 0, totalSpent: num(m.get(r.id)?._sum.total), lastOrderAt: m.get(r.id)?._max.orderDate ?? null }));
}

export async function listCustomers(f: z.infer<typeof customerList>) {
  const where: Prisma.CustomerWhereInput = { deletedAt: f.view === 'trash' ? { not: null } : null, ...(f.q ? { OR: [{ name: { contains: f.q, mode: 'insensitive' } }, { email: { contains: f.q, mode: 'insensitive' } }, { phone: { contains: f.q } }] } : {}) };
  const [total, rows] = await Promise.all([prisma.customer.count({ where }), prisma.customer.findMany({ where, orderBy: { [f.sortBy]: f.sortDir }, skip: (f.page - 1) * f.pageSize, take: f.pageSize })]);
  return { data: await withStats(rows), meta: paginationMeta(f.page, f.pageSize, total) };
}
export async function getCustomer(id: string) {
  const c = await prisma.customer.findUnique({ where: { id }, include: { addresses: { take: 5 } } });
  if (!c) throw notFound('Customer');
  const [withS] = await withStats([c]);
  return withS;
}
export async function createCustomer(d: z.infer<typeof customerInput>, userId: string) {
  const c = await prisma.customer.create({ data: d });
  await logActivity({ userId, action: 'customer.created', entity: 'customer', entityId: c.id, message: `Created customer ${c.name}` });
  return c;
}
export async function updateCustomer(id: string, d: Partial<z.infer<typeof customerInput>>) {
  return prisma.customer.update({ where: { id }, data: d });
}
export async function bulkDeleteCustomers(ids: string[], userId: string, restore = false) {
  const r = await prisma.customer.updateMany({ where: { id: { in: ids }, deletedAt: restore ? { not: null } : null }, data: restore ? { deletedAt: null, deletedBy: null } : { deletedAt: new Date(), deletedBy: userId } });
  await logActivity({ userId, action: restore ? 'customer.restored' : 'customer.deleted', entity: 'customer', message: `${restore ? 'Restored' : 'Archived'} ${r.count} customer(s)` });
  return { requested: ids.length, affected: r.count, skipped: ids.length - r.count, failed: 0 };
}
/** CSV with columns name,email,phone. Existing emails are skipped. */
export async function importCustomersCsv(buf: Buffer, userId: string) {
  let records: Record<string, string>[];
  try { records = parse(buf, { columns: (h: string[]) => h.map((x) => x.trim().toLowerCase()), skip_empty_lines: true, bom: true, trim: true }); }
  catch { throw new AppError(400, 'Could not parse CSV file', 'BAD_FILE'); }
  if (records.length > 20000) throw new AppError(400, 'Too many rows (max 20,000)', 'TOO_LARGE');
  const errors: { row: number; message: string }[] = [];
  const valid: z.infer<typeof customerInput>[] = [];
  records.forEach((r, i) => {
    const p = customerInput.safeParse({ name: r.name, email: r.email, phone: r.phone || undefined });
    if (p.success) valid.push(p.data); else errors.push({ row: i + 2, message: p.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') });
  });
  let created = 0;
  for (let i = 0; i < valid.length; i += 500) created += (await prisma.customer.createMany({ data: valid.slice(i, i + 500), skipDuplicates: true })).count;
  await logActivity({ userId, action: 'customer.imported', entity: 'customer', message: `Imported ${created} customer(s)` });
  return { totalRows: records.length, created, duplicatesSkipped: valid.length - created, failed: errors.length, errors: errors.slice(0, 200) };
}
export async function exportCustomersCsv(q?: string) {
  const { data } = await listCustomers({ page: 1, pageSize: 100, q, sortBy: 'name', sortDir: 'asc', view: 'active' });
  return toCsv(data as any, ['name', 'email', 'phone', 'totalOrders', 'totalSpent', 'lastOrderAt', 'createdAt']);
}
