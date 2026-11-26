import { randomUUID } from 'crypto';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { AppError, notFound, round2 } from '../../utils/http';
import { toCsv } from '../../utils/csv';
import { logActivity } from '../activity';
import { parseUpload } from './import.parse';
import { IMPORT_FIELDS, Mapping, ParsedOrder, RawRow, RowIssue, ValidationResult, suggestMapping, validateRows } from './import.validate';

export const mappingSchema = z.record(z.string(), z.string());
export const previewSchema = z.object({ jobId: z.string(), mapping: mappingSchema, duplicateMode: z.enum(['skip', 'update']).default('skip') });
const BATCH = 100;

export async function createJob(file: { buffer: Buffer; originalname: string; size: number }, userId: string) {
  const { headers, rows } = await parseUpload(file.buffer, file.originalname, env.MAX_IMPORT_ROWS);
  const mapping = suggestMapping(headers);
  const job = await prisma.importJob.create({ data: { userId, fileName: file.originalname.slice(0, 200), fileSize: file.size, headers, rawRows: rows as any, mapping: mapping as any, totalRows: rows.length } });
  return { jobId: job.id, fileName: job.fileName, fileSize: job.fileSize, totalRows: rows.length, headers, suggestedMapping: mapping, sampleRows: rows.slice(0, 5), fields: IMPORT_FIELDS.map((f) => ({ key: f.key, label: f.label, required: 'required' in f && !!f.required })) };
}

async function loadJob(id: string, userId: string) {
  const job = await prisma.importJob.findUnique({ where: { id } });
  if (!job) throw notFound('Import job');
  if (job.userId !== userId) throw new AppError(403, 'Not your import', 'FORBIDDEN');
  return job;
}
function sanitizeMapping(m: Record<string, string>, headers: string[]): Mapping {
  const valid = new Set(IMPORT_FIELDS.map((f) => f.key as string));
  return Object.fromEntries(Object.entries(m).filter(([k, v]) => valid.has(k) && headers.includes(v))) as Mapping;
}

/** Marks which parsed orders already exist (by order number in the "local" scope, or Shopify ID). */
async function findExisting(orders: ParsedOrder[]) {
  const nums = orders.map((o) => o.orderNumber), sids = orders.map((o) => o.shopifyOrderId).filter(Boolean) as string[];
  const found = await prisma.order.findMany({ where: { OR: [{ storeKey: 'local', orderNumber: { in: nums } }, ...(sids.length ? [{ shopifyOrderId: { in: sids } }] : [])] }, select: { id: true, orderNumber: true, shopifyOrderId: true, storeKey: true, deletedAt: true } });
  const byNum = new Map(found.filter((f) => f.storeKey === 'local').map((f) => [f.orderNumber, f]));
  const bySid = new Map(found.filter((f) => f.shopifyOrderId).map((f) => [f.shopifyOrderId!, f]));
  return (o: ParsedOrder) => byNum.get(o.orderNumber) ?? (o.shopifyOrderId ? bySid.get(o.shopifyOrderId) : undefined);
}

export async function previewJob(jobId: string, mapping: Record<string, string>, duplicateMode: 'skip' | 'update', userId: string) {
  const job = await loadJob(jobId, userId);
  const m = sanitizeMapping(mapping, job.headers as string[]);
  const rows = job.rawRows as unknown as RawRow[];
  const v = validateRows(rows, m);
  const lookup = await findExisting(v.orders);
  const dupOrders = v.orders.filter((o) => lookup(o));
  const issues: RowIssue[] = [...v.issues];
  for (const o of dupOrders) for (const r of o.rows) { issues.push({ row: r, orderNumber: o.orderNumber, kind: 'DUPLICATE', message: `Order ${o.orderNumber} already exists in the CRM (${duplicateMode === 'update' ? 'will be updated' : 'will be skipped'})` }); }
  const dupRowCount = v.duplicateRows + dupOrders.reduce((s, o) => s + o.rows.length, 0);
  await prisma.importJob.update({ where: { id: jobId }, data: { mapping: m as any, duplicateMode, status: 'VALIDATED', validRows: v.validRows - dupOrders.reduce((s, o) => s + o.rows.length, 0), invalidRows: v.invalidRows, duplicateRows: dupRowCount } });
  const dupRowSet = new Set(dupOrders.flatMap((o) => o.rows));
  const preview = rows.slice(0, 200).map((r, i) => {
    const row = i + 2; const st = v.rowStatus.get(row) ?? 'invalid';
    return { row, data: r, status: dupRowSet.has(row) ? 'duplicate' : st, errors: issues.filter((x) => x.row === row).map((x) => x.message) };
  });
  return { totalRows: rows.length, validRows: v.validRows - dupOrders.reduce((s, o) => s + o.rows.length, 0), invalidRows: v.invalidRows, duplicateRows: dupRowCount, orderCount: v.orders.length, mappingIssues: v.issues.filter((i) => i.row === 1), preview, errors: issues.slice(0, 300), errorsTruncated: issues.length > 300 };
}

export async function confirmJob(jobId: string, mapping: Record<string, string> | undefined, duplicateMode: 'skip' | 'update' | undefined, userId: string) {
  const job = await loadJob(jobId, userId);
  if (job.status === 'PROCESSING') throw new AppError(409, 'Import already running', 'ALREADY_RUNNING');
  if (job.status === 'COMPLETED') throw new AppError(409, 'Import already completed', 'ALREADY_COMPLETED');
  const m = sanitizeMapping(mapping ?? (job.mapping as any) ?? {}, job.headers as string[]);
  const mode = duplicateMode ?? (job.duplicateMode as 'skip' | 'update');
  const v = validateRows(job.rawRows as unknown as RawRow[], m); // never trust a previous preview: re-validate
  if (v.issues.some((i) => i.row === 1)) throw new AppError(400, 'Required fields are not mapped', 'MAPPING_INCOMPLETE', v.issues.filter((i) => i.row === 1));
  await prisma.importRowError.deleteMany({ where: { jobId } });
  await prisma.importJob.update({ where: { id: jobId }, data: { status: 'PROCESSING', mapping: m as any, duplicateMode: mode, processedRows: 0, importedCount: 0, updatedCount: 0, skippedCount: 0, failedCount: 0, errorMessage: null } });
  setImmediate(() => runImport(jobId, v, mode, userId).catch(async (e) => {
    logger.error('import crashed', { jobId, err: String(e) });
    await prisma.importJob.update({ where: { id: jobId }, data: { status: 'FAILED', errorMessage: String(e?.message ?? e).slice(0, 500), finishedAt: new Date() } });
  }));
  return { jobId, status: 'PROCESSING' };
}

function orderTotals(o: ParsedOrder) {
  const subtotal = round2(o.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
  const total = o.totalOverride ?? subtotal;
  return { subtotal, total, adjustment: round2(total - subtotal) };
}

/** Batch insert: 100 orders => ~5 statements (customers, addresses, orders, items) inside one transaction. */
async function insertBatch(batch: ParsedOrder[], jobId: string) {
  await prisma.$transaction(async (tx) => {
    const emails = [...new Set(batch.map((o) => o.customerEmail).filter(Boolean))] as string[];
    if (emails.length) await tx.customer.createMany({ data: emails.map((e) => ({ email: e, name: batch.find((o) => o.customerEmail === e)!.customerName })), skipDuplicates: true });
    const custs = emails.length ? await tx.customer.findMany({ where: { email: { in: emails } }, select: { id: true, email: true } }) : [];
    const cmap = new Map(custs.map((c) => [c.email!, c.id]));
    const addrs: Prisma.AddressCreateManyInput[] = [];
    const orders: Prisma.OrderCreateManyInput[] = [];
    const items: Prisma.OrderItemCreateManyInput[] = [];
    for (const o of batch) {
      const id = randomUUID(); const t = orderTotals(o);
      const mk = (text: string | null) => { if (!text) return null; const aid = randomUUID(); addrs.push({ id: aid, customerId: o.customerEmail ? cmap.get(o.customerEmail) : null, line1: text.slice(0, 200) }); return aid; };
      orders.push({ id, orderNumber: o.orderNumber, shopifyOrderId: o.shopifyOrderId, customerId: o.customerEmail ? cmap.get(o.customerEmail) : null, customerName: o.customerName, customerEmail: o.customerEmail, customerPhone: o.customerPhone, orderDate: o.orderDate, currency: o.currency, subtotal: t.subtotal, tax: t.adjustment > 0 ? t.adjustment : 0, discount: t.adjustment < 0 ? -t.adjustment : 0, total: t.total, paymentStatus: o.paymentStatus as any, fulfillmentStatus: o.fulfillmentStatus as any, source: 'IMPORT', notes: o.notes, importJobId: jobId, shippingAddressId: mk(o.shippingAddress), billingAddressId: mk(o.billingAddress) });
      for (const i of o.items) items.push({ orderId: id, productName: i.productName, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, total: round2(i.quantity * i.unitPrice) });
    }
    await tx.address.createMany({ data: addrs });
    await tx.order.createMany({ data: orders });
    await tx.orderItem.createMany({ data: items });
  }, { timeout: 60000 });
}
async function updateExisting(existingId: string, o: ParsedOrder, jobId: string) {
  const t = orderTotals(o);
  await prisma.$transaction(async (tx) => {
    await tx.orderItem.deleteMany({ where: { orderId: existingId } });
    await tx.order.update({ where: { id: existingId }, data: { customerName: o.customerName, customerEmail: o.customerEmail, customerPhone: o.customerPhone, orderDate: o.orderDate, currency: o.currency, subtotal: t.subtotal, total: t.total, paymentStatus: o.paymentStatus as any, fulfillmentStatus: o.fulfillmentStatus as any, notes: o.notes ?? undefined, importJobId: jobId, deletedAt: null, items: { create: o.items.map((i) => ({ productName: i.productName, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, total: round2(i.quantity * i.unitPrice) })) } } });
  });
}

export async function runImport(jobId: string, v: ValidationResult, mode: 'skip' | 'update', userId: string) {
  const c = { importedCount: 0, updatedCount: 0, skippedCount: 0, failedCount: 0, processedRows: 0 };
  const errors: Prisma.ImportRowErrorCreateManyInput[] = [];
  const pre = (v.issues).map((i) => ({ jobId, rowNumber: i.row, orderNumber: i.orderNumber ?? null, outcome: i.kind, field: i.field ?? null, message: i.message }));
  errors.push(...pre);
  c.failedCount = v.invalidRows; c.skippedCount = v.duplicateRows; c.processedRows = v.invalidRows + v.duplicateRows;
  const lookup = await findExisting(v.orders);
  const fresh: ParsedOrder[] = [];
  const dupRows = new Set<number>();
  for (const o of v.orders) {
    const ex = lookup(o);
    if (!ex) { fresh.push(o); continue; }
    if (mode === 'skip') { c.skippedCount += o.rows.length; c.processedRows += o.rows.length; o.rows.forEach((r) => errors.push({ jobId, rowNumber: r, orderNumber: o.orderNumber, outcome: 'DUPLICATE', message: `Order ${o.orderNumber} already exists; skipped` })); continue; }
    try { await updateExisting(ex.id, o, jobId); c.updatedCount++; } catch (e: any) { c.failedCount += o.rows.length; o.rows.forEach((r) => errors.push({ jobId, rowNumber: r, orderNumber: o.orderNumber, outcome: 'ERROR', message: `Update failed: ${String(e.message).slice(0, 200)}` })); }
    c.processedRows += o.rows.length;
  }
  void dupRows;
  for (let i = 0; i < fresh.length; i += BATCH) {
    const batch = fresh.slice(i, i + BATCH);
    try { await insertBatch(batch, jobId); c.importedCount += batch.length; }
    catch {
      // isolate the failing order(s): retry the batch one order at a time
      for (const o of batch) {
        try { await insertBatch([o], jobId); c.importedCount++; }
        catch (e: any) {
          const dup = e?.code === 'P2002';
          c.failedCount += o.rows.length;
          o.rows.forEach((r) => errors.push({ jobId, rowNumber: r, orderNumber: o.orderNumber, outcome: dup ? 'DUPLICATE' : 'ERROR', message: dup ? 'Duplicate order number or Shopify ID (concurrent import)' : `Database error: ${String(e.message).split('\n').pop()?.slice(0, 200)}` }));
        }
      }
    }
    for (const o of batch) c.processedRows += o.rows.length;
    await prisma.importJob.update({ where: { id: jobId }, data: c });
  }
  for (let i = 0; i < errors.length; i += 1000) await prisma.importRowError.createMany({ data: errors.slice(i, i + 1000) });
  await prisma.importJob.update({ where: { id: jobId }, data: { ...c, status: 'COMPLETED', finishedAt: new Date() } });
  await logActivity({ userId, action: 'import.completed', entity: 'import', entityId: jobId, message: `Bulk import finished: ${c.importedCount} imported, ${c.updatedCount} updated, ${c.skippedCount} skipped, ${c.failedCount} failed` });
}

export async function jobStatus(id: string, userId: string) {
  const j = await loadJob(id, userId);
  const { rawRows, headers, ...rest } = j;
  return { ...rest, percent: j.totalRows ? Math.min(100, Math.round((j.processedRows / j.totalRows) * 100)) : 0 };
}
export async function jobErrors(id: string, userId: string) {
  await loadJob(id, userId);
  return prisma.importRowError.findMany({ where: { jobId: id }, orderBy: { rowNumber: 'asc' }, take: 1000 });
}
/** type: errors (row/reason), failed (original rows that failed), success (orders created/updated by this job) */
export async function jobReport(id: string, userId: string, type: 'errors' | 'failed' | 'success') {
  const j = await loadJob(id, userId);
  if (type === 'success') {
    const orders = await prisma.order.findMany({ where: { importJobId: id }, select: { orderNumber: true, customerName: true, customerEmail: true, total: true, currency: true, orderDate: true } });
    return toCsv(orders as any, ['orderNumber', 'customerName', 'customerEmail', 'total', 'currency', 'orderDate']);
  }
  const errs = await prisma.importRowError.findMany({ where: { jobId: id }, orderBy: { rowNumber: 'asc' } });
  if (type === 'errors') return toCsv(errs.map((e) => ({ row: e.rowNumber, orderNumber: e.orderNumber, type: e.outcome, field: e.field, reason: e.message })), ['row', 'orderNumber', 'type', 'field', 'reason']);
  const headers = j.headers as string[]; const rows = j.rawRows as unknown as RawRow[];
  const failedRows = [...new Set(errs.filter((e) => e.outcome === 'ERROR').map((e) => e.rowNumber))].filter((r) => r > 1);
  const reasons = new Map<number, string[]>(); errs.forEach((e) => reasons.set(e.rowNumber, [...(reasons.get(e.rowNumber) ?? []), e.message]));
  return toCsv(failedRows.map((r) => ({ row: r, ...rows[r - 2], error: (reasons.get(r) ?? []).join(' | ') })), ['row', ...headers, 'error']);
}

export const TEMPLATE_CSV = 'Order Number,Shopify Order ID,Customer Name,Customer Email,Customer Phone,Order Date,Product Name,SKU,Quantity,Unit Price,Total Amount,Currency,Payment Status,Fulfillment Status,Billing Address,Shipping Address,Notes\n' +
  'IMP-1001,,Asha Raman,asha@example.com,9876543210,2025-01-15,Cotton Kurta,KUR-001,2,1499.00,,INR,paid,unfulfilled,"12 MG Road, Salem","12 MG Road, Salem",Gift wrap\n' +
  'IMP-1001,,Asha Raman,asha@example.com,9876543210,2025-01-15,Silk Scarf,SCF-010,1,899.00,,INR,paid,unfulfilled,,,\n';
