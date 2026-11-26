import { OrderFilters } from '../orders/orders.schemas';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/**
 * Deterministic natural-language -> filter translator. Used as the AI search fallback and as a safety net:
 * the LLM can only ever produce the same validated filter object, never SQL.
 */
export function parseSearchQuery(text: string, now = new Date()): Partial<OrderFilters> {
  const t = text.toLowerCase().replace(/[₹,]/g, '').replace(/\brs\.?\s*/g, '');
  const f: Partial<OrderFilters> = {};
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  if (/\byesterday\b/.test(t)) { f.from = iso(addDays(today, -1)); f.to = iso(addDays(today, -1)); }
  else if (/\btoday\b/.test(t)) { f.from = iso(today); f.to = iso(today); }
  else if (/\blast week\b/.test(t)) { f.from = iso(addDays(today, -7)); f.to = iso(today); }
  else if (/\bthis month\b/.test(t)) { f.from = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))); f.to = iso(today); }
  else if (/\blast month\b/.test(t)) { f.from = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))); f.to = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0))); }
  const ld = t.match(/\blast (\d{1,3}) days?\b/);
  if (ld) { f.from = iso(addDays(today, -Number(ld[1]))); f.to = iso(today); }

  const mi = t.match(/(?:more than|over|at least|>=?)\s*(\d+)\s*(?:products?|items?|line items?)/);
  if (mi) f.minItems = Math.max(1, Number(mi[1]) + (/more than|over/.test(mi[0]) ? 1 : 0));
  const rest = t.replace(/(?:more than|over|at least)\s*\d+\s*(?:products?|items?|line items?)/, '');
  const above = rest.match(/(?:above|over|more than|greater than|exceeding|>=?)\s*(\d+(?:\.\d+)?)/);
  if (above) f.minTotal = Number(above[1]);
  const below = rest.match(/(?:below|under|less than|cheaper than|<=?)\s*(\d+(?:\.\d+)?)/);
  if (below) f.maxTotal = Number(below[1]);

  if (/\bcancell?ed\b/.test(t)) f.status = 'CANCELLED';
  else if (/\bunfulfilled\b|\bpending fulfil+ment\b|\bnot (?:yet )?(?:shipped|fulfilled)\b/.test(t)) f.fulfillmentStatus = 'UNFULFILLED';
  else if (/\bpending\b/.test(t) && /\bpayment\b/.test(t)) f.paymentStatus = 'PENDING';
  else if (/\bpending\b/.test(t)) { f.status = 'OPEN'; f.fulfillmentStatus = 'UNFULFILLED'; }
  else if (/\bfulfilled\b/.test(t)) f.fulfillmentStatus = 'FULFILLED';
  if (/\bunpaid\b/.test(t)) f.paymentStatus = 'PENDING';
  else if (/\brefunded\b/.test(t)) f.paymentStatus = 'REFUNDED';
  else if (/\bpaid\b/.test(t)) f.paymentStatus = 'PAID';

  const city = text.match(/\b(?:from|in|to)\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)\b/);
  if (city && !/^(Orders?|Last|This|Today|Yesterday)$/.test(city[1])) f.city = city[1];
  return f;
}
