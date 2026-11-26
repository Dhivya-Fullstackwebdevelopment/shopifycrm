import OpenAI from 'openai';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { AppError, notFound, num } from '../../utils/http';
import { buildWhere, listOrders } from '../orders/orders.service';
import { orderFilterSchema } from '../orders/orders.schemas';
import { parseSearchQuery } from './nlp';
import { attention, runTool, toolDefs } from './ai.tools';
import { series, topProducts } from '../dashboard/dashboard.service';

let client: OpenAI | null = null;
export const aiConfigured = () => !!env.OPENAI_API_KEY;
const getClient = () => (client ??= new OpenAI({ apiKey: env.OPENAI_API_KEY, timeout: 25_000, maxRetries: 1 }));
/** Test seam: lets tests inject a failing/mock client. */
export const __setClient = (c: OpenAI | null) => { client = c; };

const system = () => `You are the analytics assistant of an order-management CRM. Today is ${new Date().toISOString().slice(0, 10)}. Currency is INR unless data says otherwise.
Answer ONLY from tool results. Never invent order numbers, revenue, customers or metrics; if the data does not contain it, say so. Call tools to get data (compute date ranges yourself from today's date). Be concise; use short bullet lists when listing.`;

async function fallbackAnswer(message: string) {
  const f = parseSearchQuery(message);
  const where = await buildWhere({ ...f, view: 'active' });
  const [count, sum] = await Promise.all([prisma.order.count({ where }), prisma.order.aggregate({ where: { AND: [where, { status: { not: 'CANCELLED' } }] }, _sum: { total: true } })]);
  const applied = Object.entries(f).map(([k, v]) => `${k}=${v}`).join(', ') || 'no filters';
  return `The AI assistant is currently unavailable, so here is a direct database answer (${applied}): ${count} matching order(s), revenue ${num(sum._sum.total).toLocaleString('en-IN')}. Try again shortly for a full conversational answer.`;
}

export async function chat(userId: string, message: string, conversationId?: string) {
  let convo = conversationId ? await prisma.aIConversation.findFirst({ where: { id: conversationId, userId } }) : null;
  if (conversationId && !convo) throw notFound('Conversation');
  convo ??= await prisma.aIConversation.create({ data: { userId, title: message.slice(0, 60) } });
  const history = await prisma.aIMessage.findMany({ where: { conversationId: convo.id }, orderBy: { createdAt: 'asc' }, take: 12 });
  await prisma.aIMessage.create({ data: { conversationId: convo.id, role: 'user', content: message } });

  let answer: string, ai = true; const toolsUsed: string[] = [];
  try {
    if (!aiConfigured()) throw new Error('OPENAI_API_KEY not set');
    const msgs: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: 'system', content: system() }, ...history.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })), { role: 'user', content: message }];
    const tools: OpenAI.Chat.ChatCompletionTool[] = toolDefs.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters as any } }));
    for (let i = 0; i < 5; i++) {
      const res = await getClient().chat.completions.create({ model: env.OPENAI_MODEL, messages: msgs, tools, tool_choice: 'auto', temperature: 0.2 });
      const m = res.choices[0].message;
      if (!m.tool_calls?.length) { answer = m.content ?? 'I could not produce an answer.'; break; }
      msgs.push(m);
      for (const tc of m.tool_calls) {
        if (tc.type !== 'function') continue;
        toolsUsed.push(tc.function.name);
        let out: unknown;
        try { out = await runTool(tc.function.name, JSON.parse(tc.function.arguments || '{}')); } catch (e: any) { out = { error: `Tool failed: ${String(e.message).slice(0, 150)}` }; }
        msgs.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(out).slice(0, 12000) });
      }
      if (i === 4) throw new Error('Too many tool iterations');
    }
    answer ??= 'I could not produce an answer.';
  } catch (e: any) {
    logger.error('AI chat failed', { err: String(e?.message ?? e) });
    ai = false; answer = await fallbackAnswer(message);
  }
  await prisma.aIMessage.create({ data: { conversationId: convo.id, role: 'assistant', content: answer } });
  return { conversationId: convo.id, answer, ai, toolsUsed };
}

/** Natural-language search -> validated filter object -> normal paginated order query. */
const aiFilters = orderFilterSchema.omit({ view: true, q: true, customerId: true, tag: true }).partial().extend({ q: z.string().max(80).optional() });
export async function aiSearch(query: string) {
  let filters: Partial<z.infer<typeof aiFilters>> | null = null, by: 'ai' | 'rules' = 'rules';
  if (aiConfigured()) {
    try {
      const res = await getClient().chat.completions.create({
        model: env.OPENAI_MODEL, temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: `Translate an order search request into a JSON filter object. Today is ${new Date().toISOString().slice(0, 10)}. Allowed keys: q (text: order number/customer/product), status (OPEN|CLOSED|CANCELLED), paymentStatus (PENDING|PAID|PARTIALLY_PAID|REFUNDED|VOIDED), fulfillmentStatus (UNFULFILLED|PARTIAL|FULFILLED), source (SHOPIFY|CRM|IMPORT), from/to (YYYY-MM-DD), minTotal, maxTotal (numbers), city, minItems (integer: minimum number of line items). Omit unknown keys. "pending" orders = status OPEN + fulfillmentStatus UNFULFILLED. Output JSON only.` }, { role: 'user', content: query }],
      });
      const parsed = aiFilters.safeParse(JSON.parse(res.choices[0].message.content ?? '{}'));
      if (parsed.success) { filters = parsed.data; by = 'ai'; }
    } catch (e) { logger.warn('AI search failed, using rules', { err: String(e) }); }
  }
  filters ??= parseSearchQuery(query);
  const result = await listOrders({ ...(filters as any), view: 'active', page: 1, pageSize: 25, sortBy: 'orderDate', sortDir: 'desc' });
  return { interpretedBy: by, filters, ...result };
}

/** Order summary. Only non-identifying facts are sent to the model (no name, email, phone or address). */
export async function orderSummary(orderId: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true, shippingAddress: { select: { city: true, country: true } } } });
  if (!o) throw notFound('Order');
  const ageDays = Math.floor((Date.now() - o.orderDate.getTime()) / 86_400_000);
  const facts = { orderNumber: o.orderNumber, ageDays, currency: o.currency, subtotal: num(o.subtotal), discount: num(o.discount), tax: num(o.tax), shipping: num(o.shipping), total: num(o.total), status: o.status, paymentStatus: o.paymentStatus, fulfillmentStatus: o.fulfillmentStatus, source: o.source, shipToCity: o.shippingAddress?.city ?? null, items: o.items.map((i) => ({ name: i.productName, qty: i.quantity, unitPrice: num(i.unitPrice) })) };
  const flags: string[] = [];
  if (o.status === 'OPEN' && o.fulfillmentStatus === 'UNFULFILLED' && ageDays > 3) flags.push(`Unfulfilled for ${ageDays} days`);
  if (o.paymentStatus === 'PENDING' && ageDays > 3) flags.push(`Payment pending for ${ageDays} days`);
  const avg = await prisma.order.aggregate({ _avg: { total: true }, where: { deletedAt: null } });
  if (num(avg._avg.total) > 0 && num(o.total) > num(avg._avg.total) * 3) flags.push('Total is more than 3x the average order value');
  if (o.items.some((i) => i.quantity >= 10)) flags.push('Contains a large quantity line (10+ units)');
  const template = `Order ${o.orderNumber}: ${o.items.length} item(s), total ${facts.total} ${o.currency}. Payment ${o.paymentStatus.toLowerCase()}, fulfillment ${o.fulfillmentStatus.toLowerCase()}, status ${o.status.toLowerCase()}.`;
  if (!aiConfigured()) return { ai: false, summary: template, flags, customerMessage: null };
  try {
    const res = await getClient().chat.completions.create({ model: env.OPENAI_MODEL, temperature: 0.3, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: 'You summarise one e-commerce order for staff. Use ONLY the supplied JSON. Return JSON {"summary": string (2-3 sentences), "customerMessage": string (a short friendly status update addressed to "Hi there"), "highlights": string[]}.' }, { role: 'user', content: JSON.stringify({ facts, flags }) }] });
    const j = JSON.parse(res.choices[0].message.content ?? '{}');
    return { ai: true, summary: String(j.summary ?? template), flags: [...flags, ...(Array.isArray(j.highlights) ? j.highlights.map(String) : [])], customerMessage: j.customerMessage ? String(j.customerMessage) : null };
  } catch (e) { logger.error('AI order summary failed', { err: String(e) }); return { ai: false, summary: template, flags, customerMessage: null }; }
}

/** Deterministic metrics first (always available), optional AI narrative on top (aggregates only, no PII). */
export async function insights() {
  const now = new Date(); const iso = (d: Date) => d.toISOString().slice(0, 10);
  const last7 = await series({ range: '7d' }); const prev = await series({ range: 'custom', from: iso(new Date(now.getTime() - 13 * 86_400_000)), to: iso(new Date(now.getTime() - 7 * 86_400_000)) });
  const sum = (a: { revenue: number; orders: number }[], k: 'revenue' | 'orders') => a.reduce((s, x) => s + x[k], 0);
  const rev = sum(last7, 'revenue'), prevRev = sum(prev, 'revenue'), ord = sum(last7, 'orders'), prevOrd = sum(prev, 'orders');
  const pct = (a: number, b: number) => (b === 0 ? null : Math.round(((a - b) / b) * 1000) / 10);
  const [products, att, high, repeat] = await Promise.all([
    topProducts({ range: '30d' }, 5), attention(),
    prisma.order.findMany({ where: { deletedAt: null, orderDate: { gte: new Date(now.getTime() - 30 * 86_400_000) } }, orderBy: { total: 'desc' }, take: 5, select: { orderNumber: true, total: true, currency: true } }),
    prisma.$queryRaw<{ name: string; orders: number }[]>`SELECT "customerName" AS name, COUNT(*)::int AS orders FROM "Order" WHERE "deletedAt" IS NULL AND "orderDate" > NOW() - INTERVAL '90 days' GROUP BY "customerId","customerName" HAVING COUNT(*) >= 3 ORDER BY orders DESC LIMIT 5`,
  ]);
  const metrics = { last7Days: { revenue: rev, orders: ord }, previous7Days: { revenue: prevRev, orders: prevOrd }, revenueChangePct: pct(rev, prevRev), orderChangePct: pct(ord, prevOrd), topProducts30d: products, highValueOrders30d: high.map((h) => ({ ...h, total: num(h.total) })), repeatCustomers90d: repeat, attention: att };
  const recs: string[] = [];
  if (att.unfulfilledOver3Days.length) recs.push(`${att.unfulfilledOver3Days.length} open order(s) have been unfulfilled for over 3 days.`);
  if (att.pendingPaymentOver3Days.length) recs.push(`${att.pendingPaymentOver3Days.length} order(s) still await payment after 3+ days.`);
  if (att.possibleDuplicates.length) recs.push(`${att.possibleDuplicates.length} possible duplicate order pair(s): same customer and amount within 24 hours.`);
  if (att.unusuallyLargeOrders.length) recs.push(`${att.unusuallyLargeOrders.length} unusually large order(s) worth a manual review.`);
  const fallbackNarrative = `Last 7 days: ${ord} orders and revenue ${rev.toLocaleString('en-IN')}${metrics.revenueChangePct !== null ? ` (${metrics.revenueChangePct >= 0 ? '+' : ''}${metrics.revenueChangePct}% vs previous 7 days)` : ''}.`;
  let narrative = fallbackNarrative, ai = false;
  if (aiConfigured()) {
    try {
      const res = await getClient().chat.completions.create({ model: env.OPENAI_MODEL, temperature: 0.3, messages: [{ role: 'system', content: 'You are a retail analyst. Write a 4-6 sentence business summary from these aggregated CRM metrics. Use only the numbers given. Mention trends, best sellers and risks.' }, { role: 'user', content: JSON.stringify({ ...metrics, repeatCustomers90d: repeat.length }) }] });
      narrative = res.choices[0].message.content ?? fallbackNarrative; ai = true;
    } catch (e) { logger.error('AI insights failed', { err: String(e) }); }
  }
  if (!ai && !aiConfigured()) void new AppError(0, '');
  return { ai, narrative, metrics, recommendations: recs };
}
