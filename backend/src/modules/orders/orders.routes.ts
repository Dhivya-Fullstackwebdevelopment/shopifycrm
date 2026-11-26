import { Router } from 'express';
import { z } from 'zod';
import { authenticate, managerUp } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/http';
import { adminOnly } from '../../middleware/auth';
import * as svc from './orders.service';
import * as s from './orders.schemas';

export const ordersRouter = Router();
ordersRouter.use(authenticate);

ordersRouter.get('/', validate(s.orderListSchema, 'query'), asyncHandler(async (req, res) => res.json(await svc.listOrders(req.query as any))));
ordersRouter.get('/export', managerUp, validate(s.orderFilterSchema, 'query'), asyncHandler(async (req, res) => {
  res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', 'attachment; filename="orders.csv"');
  res.send(await svc.exportOrdersCsv({ filter: req.query as any }));
}));
ordersRouter.post('/bulk-export', validate(s.selectionSchema), asyncHandler(async (req, res) => {
  res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', 'attachment; filename="orders-export.csv"');
  res.send(await svc.exportOrdersCsv(req.body));
}));
ordersRouter.post('/bulk-delete', managerUp, validate(s.bulkDeleteSchema), asyncHandler(async (req, res) => res.json({ data: await svc.bulkDelete(req.body, req.body.reason, req.user!.id) })));
ordersRouter.post('/bulk-archive', managerUp, validate(s.selectionSchema), asyncHandler(async (req, res) => res.json({ data: await svc.bulkArchive(req.body, req.user!.id) })));
ordersRouter.post('/bulk-restore', managerUp, validate(s.selectionSchema), asyncHandler(async (req, res) => res.json({ data: await svc.bulkRestore(req.body, req.user!.id) })));
ordersRouter.post('/bulk-purge', adminOnly, validate(s.selectionSchema), asyncHandler(async (req, res) => res.json({ data: await svc.bulkPurge(req.body, req.user!.id) })));
ordersRouter.post('/bulk-status', managerUp, validate(s.bulkStatusSchema), asyncHandler(async (req, res) => res.json({ data: await svc.bulkStatus(req.body, req.user!.id) })));
ordersRouter.post('/bulk-tags', managerUp, validate(s.bulkTagsSchema), asyncHandler(async (req, res) => res.json({ data: await svc.bulkTags(req.body, req.user!.id) })));

ordersRouter.post('/', validate(s.createOrderSchema), asyncHandler(async (req, res) => {
  const r = await svc.createOrder(req.body, req.user!.id);
  res.status(r.duplicate ? 200 : 201).json({ data: r.order, meta: { duplicate: r.duplicate, shopify: r.shopify } });
}));
ordersRouter.get('/:id', asyncHandler(async (req, res) => res.json({ data: await svc.getOrder(req.params.id) })));
ordersRouter.put('/:id', validate(s.updateOrderSchema), asyncHandler(async (req, res) => {
  // STAFF may only update fulfillment status, notes and tags
  let body = req.body;
  if (req.user!.role === 'STAFF') body = Object.fromEntries(Object.entries(body).filter(([k]) => ['fulfillmentStatus', 'notes', 'tags'].includes(k)));
  res.json({ data: await svc.updateOrder(req.params.id, body, req.user!.id) });
}));
ordersRouter.delete('/:id', managerUp, validate(z.object({ reason: z.string().max(300).optional() }).default({})), asyncHandler(async (req, res) =>
  res.json({ data: await svc.bulkDelete({ ids: [req.params.id] }, req.body?.reason, req.user!.id) })));
ordersRouter.post('/:id/notes', validate(z.object({ body: z.string().trim().min(1).max(2000), internal: z.boolean().default(true) })), asyncHandler(async (req, res) =>
  res.status(201).json({ data: await svc.addNote(req.params.id, req.user!.id, req.body.body, req.body.internal) })));
ordersRouter.post('/:id/sync', managerUp, asyncHandler(async (req, res) => res.json({ data: await svc.syncOrderFromShopify(req.params.id, req.user!.id) })));
ordersRouter.post('/:id/shopify-cancel', managerUp, asyncHandler(async (req, res) => res.json({ data: await svc.cancelInShopify(req.params.id, req.user!.id) })));
