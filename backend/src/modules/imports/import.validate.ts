/** Pure (DB-free) parsing + validation of import rows so it is unit-testable. */
export const IMPORT_FIELDS = [
  { key: 'orderNumber', label: 'Order number', required: true, aliases: ['order number', 'order no', 'order #', 'order', 'name', 'order_number'] },
  { key: 'shopifyOrderId', label: 'Shopify order ID', aliases: ['shopify order id', 'shopify id', 'shopify_order_id'] },
  { key: 'customerName', label: 'Customer name', required: true, aliases: ['customer name', 'customer', 'name of customer', 'customer_name'] },
  { key: 'customerEmail', label: 'Customer email', aliases: ['customer email', 'email', 'customer_email'] },
  { key: 'customerPhone', label: 'Customer phone', aliases: ['customer phone', 'phone', 'mobile', 'customer_phone'] },
  { key: 'orderDate', label: 'Order date', aliases: ['order date', 'date', 'created at', 'created_at', 'order_date'] },
  { key: 'productName', label: 'Product name', required: true, aliases: ['product name', 'product', 'item', 'lineitem name', 'product_name'] },
  { key: 'sku', label: 'SKU', aliases: ['sku', 'lineitem sku'] },
  { key: 'quantity', label: 'Quantity', required: true, aliases: ['quantity', 'qty', 'lineitem quantity'] },
  { key: 'unitPrice', label: 'Unit price', required: true, aliases: ['unit price', 'price', 'lineitem price', 'unit_price'] },
  { key: 'totalAmount', label: 'Total amount', aliases: ['total amount', 'total', 'order total', 'total_amount'] },
  { key: 'currency', label: 'Currency', aliases: ['currency'] },
  { key: 'paymentStatus', label: 'Payment status', aliases: ['payment status', 'financial status', 'payment_status'] },
  { key: 'fulfillmentStatus', label: 'Fulfillment status', aliases: ['fulfillment status', 'fulfilment status', 'fulfillment_status'] },
  { key: 'billingAddress', label: 'Billing address', aliases: ['billing address', 'billing_address'] },
  { key: 'shippingAddress', label: 'Shipping address', aliases: ['shipping address', 'shipping_address', 'address'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note'] },
] as const;
export type FieldKey = (typeof IMPORT_FIELDS)[number]['key'];
export type Mapping = Partial<Record<FieldKey, string>>; // CRM field -> source column header
export type RawRow = Record<string, string>;

export function suggestMapping(headers: string[]): Mapping {
  const norm = (s: string) => s.toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const m: Mapping = {};
  for (const f of IMPORT_FIELDS) {
    const hit = headers.find((h) => norm(h) === norm(f.label) || f.aliases.some((a) => norm(a) === norm(h)));
    if (hit && !Object.values(m).includes(hit)) m[f.key] = hit;
  }
  return m;
}

const CURRENCIES = new Set(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['INR', 'USD', 'EUR', 'GBP']);
const PAYMENT: Record<string, string> = { pending: 'PENDING', unpaid: 'PENDING', authorized: 'PENDING', paid: 'PAID', 'partially paid': 'PARTIALLY_PAID', partially_paid: 'PARTIALLY_PAID', partial: 'PARTIALLY_PAID', refunded: 'REFUNDED', voided: 'VOIDED' };
const FULFILL: Record<string, string> = { unfulfilled: 'UNFULFILLED', pending: 'UNFULFILLED', partial: 'PARTIAL', 'partially fulfilled': 'PARTIAL', fulfilled: 'FULFILLED', shipped: 'FULFILLED', delivered: 'FULFILLED' };

export function parseDate(v: string): Date | null {
  const s = v.trim();
  if (!s) return null;
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/); // dd/mm/yyyy (Indian/UK convention)
  const d = dmy ? new Date(Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1])) : new Date(s);
  if (isNaN(+d) || d.getUTCFullYear() < 2000 || d > new Date(Date.now() + 86_400_000 * 2)) return null;
  if (dmy && (d.getUTCDate() !== +dmy[1] || d.getUTCMonth() !== +dmy[2] - 1)) return null;
  return d;
}
const parseNum = (s: string) => (/^-?\d+(\.\d+)?$/.test(s.replace(/[,₹$€£\s]/g, '')) ? Number(s.replace(/[,₹$€£\s]/g, '')) : NaN);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface RowIssue { row: number; orderNumber?: string; field?: string; message: string; kind: 'ERROR' | 'DUPLICATE' }
export interface ParsedOrder {
  orderNumber: string; shopifyOrderId: string | null; customerName: string; customerEmail: string | null; customerPhone: string | null;
  orderDate: Date; currency: string; paymentStatus: string; fulfillmentStatus: string; billingAddress: string | null; shippingAddress: string | null; notes: string | null;
  totalOverride: number | null; items: { productName: string; sku: string | null; quantity: number; unitPrice: number }[]; rows: number[];
}
export interface ValidationResult { orders: ParsedOrder[]; issues: RowIssue[]; rowStatus: Map<number, 'valid' | 'invalid' | 'duplicate'>; invalidRows: number; validRows: number; duplicateRows: number }

/** Row numbers are spreadsheet-style: header is row 1, first data row is row 2. */
export function validateRows(rows: RawRow[], mapping: Mapping): ValidationResult {
  const issues: RowIssue[] = [];
  const rowStatus = new Map<number, 'valid' | 'invalid' | 'duplicate'>();
  const groups = new Map<string, ParsedOrder>();
  const badGroups = new Set<string>();
  const seenLines = new Set<string>();
  const get = (r: RawRow, k: FieldKey) => (mapping[k] ? String(r[mapping[k]!] ?? '').trim() : '');

  for (const f of IMPORT_FIELDS) if ('required' in f && f.required && !mapping[f.key])
    issues.push({ row: 1, field: f.key, message: `Required field "${f.label}" is not mapped to a column`, kind: 'ERROR' });
  const unmapped = IMPORT_FIELDS.some((f) => 'required' in f && f.required && !mapping[f.key]);
  if (unmapped) return { orders: [], issues, rowStatus, invalidRows: rows.length, validRows: 0, duplicateRows: 0 };

  rows.forEach((r, idx) => {
    const row = idx + 2;
    const errs: { field: FieldKey; message: string }[] = [];
    const orderNumber = get(r, 'orderNumber');
    if (!orderNumber) errs.push({ field: 'orderNumber', message: 'Order number is missing' });
    else if (orderNumber.length > 60) errs.push({ field: 'orderNumber', message: 'Order number is too long (max 60)' });
    const customerName = get(r, 'customerName');
    if (!customerName) errs.push({ field: 'customerName', message: 'Customer name is missing' });
    const email = get(r, 'customerEmail').toLowerCase();
    if (email && !EMAIL.test(email)) errs.push({ field: 'customerEmail', message: `Invalid email "${email}"` });
    const productName = get(r, 'productName');
    if (!productName) errs.push({ field: 'productName', message: 'Product name is missing' });
    const qtyS = get(r, 'quantity'), qty = parseNum(qtyS);
    if (!qtyS) errs.push({ field: 'quantity', message: 'Quantity is missing' });
    else if (isNaN(qty)) errs.push({ field: 'quantity', message: `Quantity "${qtyS}" is not a number` });
    else if (!Number.isInteger(qty) || qty <= 0) errs.push({ field: 'quantity', message: `Quantity must be a positive whole number (got ${qtyS})` });
    const priceS = get(r, 'unitPrice'), price = parseNum(priceS);
    if (!priceS) errs.push({ field: 'unitPrice', message: 'Unit price is missing' });
    else if (isNaN(price)) errs.push({ field: 'unitPrice', message: `Unit price "${priceS}" is not a number` });
    else if (price < 0) errs.push({ field: 'unitPrice', message: 'Unit price cannot be negative' });
    const totalS = get(r, 'totalAmount'); let total: number | null = null;
    if (totalS) { total = parseNum(totalS); if (isNaN(total) || total < 0) { errs.push({ field: 'totalAmount', message: `Invalid total amount "${totalS}"` }); total = null; } }
    const dateS = get(r, 'orderDate'); let date = new Date();
    if (dateS) { const d = parseDate(dateS); if (!d) errs.push({ field: 'orderDate', message: `Invalid date "${dateS}" (use YYYY-MM-DD or DD/MM/YYYY)` }); else date = d; }
    const cur = (get(r, 'currency') || 'INR').toUpperCase();
    if (!CURRENCIES.has(cur)) errs.push({ field: 'currency', message: `Invalid currency "${cur}"` });
    const payS = get(r, 'paymentStatus').toLowerCase(); const pay = payS ? PAYMENT[payS] : 'PENDING';
    if (payS && !pay) errs.push({ field: 'paymentStatus', message: `Invalid payment status "${payS}"` });
    const fulS = get(r, 'fulfillmentStatus').toLowerCase(); const ful = fulS ? FULFILL[fulS] : 'UNFULFILLED';
    if (fulS && !ful) errs.push({ field: 'fulfillmentStatus', message: `Invalid fulfillment status "${fulS}"` });

    const lineKey = `${orderNumber}|${get(r, 'sku') || productName}|${qtyS}|${priceS}`;
    if (!errs.length && seenLines.has(lineKey)) { issues.push({ row, orderNumber, kind: 'DUPLICATE', message: 'Duplicate row: same order number, product, quantity and price already appear earlier in the file' }); rowStatus.set(row, 'duplicate'); return; }
    seenLines.add(lineKey);

    if (errs.length) {
      errs.forEach((e) => issues.push({ row, orderNumber: orderNumber || undefined, field: e.field, message: e.message, kind: 'ERROR' }));
      rowStatus.set(row, 'invalid');
      if (orderNumber) badGroups.add(orderNumber);
      return;
    }
    rowStatus.set(row, 'valid');
    let g = groups.get(orderNumber);
    if (!g) {
      g = { orderNumber, shopifyOrderId: get(r, 'shopifyOrderId') || null, customerName, customerEmail: email || null, customerPhone: get(r, 'customerPhone') || null, orderDate: date, currency: cur, paymentStatus: pay, fulfillmentStatus: ful, billingAddress: get(r, 'billingAddress') || null, shippingAddress: get(r, 'shippingAddress') || null, notes: get(r, 'notes') || null, totalOverride: total, items: [], rows: [] };
      groups.set(orderNumber, g);
    } else if (g.customerEmail && email && g.customerEmail !== email) {
      issues.push({ row, orderNumber, field: 'customerEmail', message: `Rows of order ${orderNumber} have different customer emails`, kind: 'ERROR' });
      rowStatus.set(row, 'invalid'); badGroups.add(orderNumber); return;
    }
    g.items.push({ productName, sku: get(r, 'sku') || null, quantity: qty, unitPrice: price });
    g.rows.push(row);
  });

  // an order with any invalid line is rejected as a whole so we never import half an order
  for (const num of badGroups) {
    const g = groups.get(num);
    if (!g) continue;
    for (const row of g.rows) { rowStatus.set(row, 'invalid'); issues.push({ row, orderNumber: num, kind: 'ERROR', message: 'Skipped because another line of this order failed validation' }); }
    groups.delete(num);
  }
  const vals = [...rowStatus.values()];
  return { orders: [...groups.values()], issues: issues.sort((a, b) => a.row - b.row), rowStatus, validRows: vals.filter((v) => v === 'valid').length, invalidRows: vals.filter((v) => v === 'invalid').length, duplicateRows: vals.filter((v) => v === 'duplicate').length };
}
