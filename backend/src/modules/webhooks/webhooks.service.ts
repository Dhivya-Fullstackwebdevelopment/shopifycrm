import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { upsertShopifyOrder } from '../shopify/orderUpsert';

/** HMAC-SHA256 over the RAW request bytes, base64, compared in constant time. */
export function verifyShopifyHmac(raw: Buffer, header: string | undefined, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const digest = crypto.createHmac('sha256', secret).update(raw).digest();
  let given: Buffer;
  try { given = Buffer.from(header, 'base64'); } catch { return false; }
  return given.length === digest.length && crypto.timingSafeEqual(given, digest);
}
export const webhookSecret = () => env.SHOPIFY_WEBHOOK_SECRET ?? env.SHOPIFY_API_SECRET;

export type ReceiveResult = { status: 200 | 400 | 401 | 503; body: Record<string, unknown> };

/**
 * Receive pipeline:
 *  1. verify HMAC on raw body (reject 401 before anything is parsed or stored)
 *  2. derive idempotency key: X-Shopify-Event-Id (falls back to X-Shopify-Webhook-Id, then payload hash)
 *  3. INSERT event row; unique(eventId) violation => duplicate delivery, ack 200 and do nothing else
 *  4. process (upsert order). Failure is recorded on the row (status FAILED) and the retry worker re-attempts;
 *     we still ack 200 because the event is durably stored (Shopify would otherwise retry and eventually drop the subscription)
 */
export async function receiveWebhook(a: { raw: Buffer; hmac?: string; topic: string; eventId?: string; webhookId?: string; shopDomain?: string }): Promise<ReceiveResult> {
  const secret = webhookSecret();
  if (!secret) { logger.error('Webhook received but no webhook secret configured'); return { status: 503, body: { error: 'Webhook secret not configured' } }; }
  if (!verifyShopifyHmac(a.raw, a.hmac, secret)) { logger.warn('Rejected webhook: bad signature', { topic: a.topic, shop: a.shopDomain }); return { status: 401, body: { error: 'Invalid signature' } }; }

  let payload: any;
  try { payload = JSON.parse(a.raw.toString('utf8')); } catch { return { status: 400, body: { error: 'Invalid JSON' } }; }
  const eventId = a.eventId ?? a.webhookId ?? crypto.createHash('sha256').update(a.topic).update(a.raw).digest('hex');
  const store = a.shopDomain ? await prisma.shopifyStore.findUnique({ where: { shopDomain: a.shopDomain.toLowerCase() } }) : null;

  let event;
  try {
    event = await prisma.webhookEvent.create({ data: { eventId, topic: a.topic, shopDomain: a.shopDomain, storeId: store?.id, shopifyOrderId: payload?.id ? String(payload.id) : null, orderNumber: payload?.name ?? null, payload } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      await prisma.webhookEvent.update({ where: { eventId }, data: { duplicateCount: { increment: 1 } } }).catch(() => undefined);
      logger.info('Duplicate webhook ignored', { eventId, topic: a.topic });
      return { status: 200, body: { ok: true, duplicate: true } };
    }
    throw e;
  }
  await processEvent(event.id);
  return { status: 200, body: { ok: true } };
}

export async function processEvent(id: string): Promise<'PROCESSED' | 'FAILED'> {
  const ev = await prisma.webhookEvent.findUnique({ where: { id } });
  if (!ev) return 'FAILED';
  try {
    const store = ev.storeId ? await prisma.shopifyStore.findUnique({ where: { id: ev.storeId } }) : null;
    if (!store) throw new Error(`Unknown shop ${ev.shopDomain ?? '(none)'}; connect the store first`);
    const r = await upsertShopifyOrder(store.id, ev.payload);
    await prisma.webhookEvent.update({ where: { id }, data: { status: 'PROCESSED', attempts: { increment: 1 }, lastAttemptAt: new Date(), processedAt: new Date(), error: r.skippedStale ? 'Ignored stale update (CRM already has a newer version)' : null } });
    await prisma.activityLog.create({ data: { action: 'webhook.processed', entity: 'order', entityId: r.orderId, orderId: r.orderId, message: `Webhook ${ev.topic} ${r.skippedStale ? 'ignored (stale)' : r.created ? 'created order' : 'updated order'}` } });
    return 'PROCESSED';
  } catch (e: any) {
    logger.error('Webhook processing failed', { id, err: String(e?.message ?? e) });
    await prisma.webhookEvent.update({ where: { id }, data: { status: 'FAILED', attempts: { increment: 1 }, lastAttemptAt: new Date(), error: String(e?.message ?? e).slice(0, 500) } });
    return 'FAILED';
  }
}

/** Recovery: every minute re-process FAILED events with exponential backoff (1,2,4,8,16 min), max 5 attempts. */
export function startRetryWorker() {
  const tick = async () => {
    try {
      const failed = await prisma.webhookEvent.findMany({ where: { status: 'FAILED', attempts: { lt: 5 } }, take: 20, orderBy: { receivedAt: 'asc' } });
      for (const ev of failed) {
        const waitMs = 60_000 * 2 ** Math.max(0, ev.attempts - 1);
        if (ev.lastAttemptAt && Date.now() - ev.lastAttemptAt.getTime() < waitMs) continue;
        await processEvent(ev.id);
      }
    } catch (e) { logger.error('retry worker error', { err: String(e) }); }
  };
  const t = setInterval(tick, 60_000);
  t.unref();
  return t;
}
