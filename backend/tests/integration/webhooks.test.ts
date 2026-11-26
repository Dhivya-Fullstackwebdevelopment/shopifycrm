import crypto from 'crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, reset } from './helpers';
import { prisma } from '../../src/lib/prisma';
import { sampleOrder } from '../unit/shopify.test';

const SECRET = 'shpss_test_secret';
const send = (path: string, body: any, opts: { event?: string; sig?: string; shop?: string } = {}) => {
  const raw = JSON.stringify(body);
  return api().post(`/api/webhooks/shopify/orders/${path}`).set('Content-Type', 'application/json')
    .set('X-Shopify-Hmac-Sha256', opts.sig ?? crypto.createHmac('sha256', SECRET).update(raw).digest('base64'))
    .set('X-Shopify-Event-Id', opts.event ?? crypto.randomUUID()).set('X-Shopify-Shop-Domain', opts.shop ?? 'demo.myshopify.com').set('X-Shopify-Topic', 'orders/create').send(raw);
};
beforeEach(async () => { await reset(); await prisma.shopifyStore.create({ data: { shopDomain: 'demo.myshopify.com', accessTokenEnc: 'x' } }); });

describe('Shopify webhooks', () => {
  it('rejects invalid signatures and stores nothing', async () => {
    const r = await send('create', sampleOrder(), { sig: 'AAAA' });
    expect(r.status).toBe(401); expect(await prisma.order.count()).toBe(0); expect(await prisma.webhookEvent.count()).toBe(0);
  });
  it('creates the order on a valid orders/create delivery', async () => {
    const r = await send('create', sampleOrder());
    expect(r.status).toBe(200);
    const o = await prisma.order.findFirstOrThrow({ include: { items: true } });
    expect(o).toMatchObject({ orderNumber: '#1001', shopifyOrderId: '820982911946154500', source: 'SHOPIFY' }); expect(o.items).toHaveLength(1);
    expect((await prisma.webhookEvent.findFirstOrThrow()).status).toBe('PROCESSED');
  });
  it('handles duplicate deliveries idempotently', async () => {
    await send('create', sampleOrder(), { event: 'evt-1' });
    const dup = await send('create', sampleOrder(), { event: 'evt-1' });
    expect(dup.status).toBe(200); expect(dup.body.duplicate).toBe(true);
    expect(await prisma.order.count()).toBe(1); expect(await prisma.webhookEvent.count()).toBe(1);
    expect((await prisma.webhookEvent.findFirstOrThrow()).duplicateCount).toBe(1);
  });
  it('applies updates and ignores stale (out-of-order) updates', async () => {
    await send('create', sampleOrder());
    await send('update', sampleOrder({ financial_status: 'refunded', updated_at: '2025-02-02T00:00:00Z' }));
    expect((await prisma.order.findFirstOrThrow()).paymentStatus).toBe('REFUNDED');
    await send('update', sampleOrder({ financial_status: 'pending', updated_at: '2025-02-01T11:00:00Z' }));
    expect((await prisma.order.findFirstOrThrow()).paymentStatus).toBe('REFUNDED');
    expect(await prisma.order.count()).toBe(1);
  });
  it('records failures for unknown shops so they can be retried', async () => {
    const r = await send('create', sampleOrder(), { shop: 'unknown.myshopify.com' });
    expect(r.status).toBe(200); expect((await prisma.webhookEvent.findFirstOrThrow()).status).toBe('FAILED');
  });
});
