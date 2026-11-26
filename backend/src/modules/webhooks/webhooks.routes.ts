import express, { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, managerUp } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { AppError, asyncHandler, paginationMeta } from '../../utils/http';
import { processEvent, receiveWebhook } from './webhooks.service';

export const webhooksRouter = Router();

// Raw body parser ONLY for the Shopify endpoints: HMAC must be computed on the exact bytes Shopify sent.
const shopify = Router();
shopify.use(express.raw({ type: '*/*', limit: '5mb' }));
const handler = (topic: string) => asyncHandler(async (req, res) => {
  const r = await receiveWebhook({
    raw: Buffer.isBuffer(req.body) ? req.body : Buffer.from(''), hmac: req.get('X-Shopify-Hmac-Sha256'), topic: req.get('X-Shopify-Topic') ?? topic,
    eventId: req.get('X-Shopify-Event-Id'), webhookId: req.get('X-Shopify-Webhook-Id'), shopDomain: req.get('X-Shopify-Shop-Domain'),
  });
  res.status(r.status).json(r.body);
});
shopify.post('/orders/create', handler('orders/create'));
shopify.post('/orders/update', handler('orders/updated'));
shopify.post('/orders/cancelled', handler('orders/cancelled'));
webhooksRouter.use('/shopify', shopify);

// Authenticated history + retry (JSON, no raw body needed)
webhooksRouter.get('/events', authenticate, validate(z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), status: z.enum(['RECEIVED', 'PROCESSED', 'FAILED']).optional() }), 'query'), asyncHandler(async (req, res) => {
  const { page, pageSize, status } = req.query as any;
  const where = status ? { status } : {};
  const [total, rows] = await Promise.all([
    prisma.webhookEvent.count({ where }),
    prisma.webhookEvent.findMany({ where, orderBy: { receivedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, eventId: true, topic: true, shopDomain: true, shopifyOrderId: true, orderNumber: true, status: true, attempts: true, error: true, receivedAt: true, processedAt: true, duplicateCount: true } }),
  ]);
  res.json({ data: rows, meta: paginationMeta(page, pageSize, total) });
}));
webhooksRouter.post('/events/:id/retry', authenticate, managerUp, asyncHandler(async (req, res) => {
  const ev = await prisma.webhookEvent.findUnique({ where: { id: req.params.id } });
  if (!ev) throw new AppError(404, 'Event not found', 'NOT_FOUND');
  res.json({ data: { status: await processEvent(ev.id) } });
}));
