import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { authenticate, adminOnly, managerUp } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/http';
import * as svc from './shopify.service';

export const shopifyRouter = Router();

// Public: Shopify redirects the merchant's browser here after approval (no bearer token available).
shopifyRouter.get('/auth/callback', asyncHandler(async (req, res) => {
  try { await svc.completeOAuth(req.query as Record<string, string>); res.redirect(`${env.FRONTEND_URL}/shopify?connected=1`); }
  catch (e: any) { res.redirect(`${env.FRONTEND_URL}/shopify?error=${encodeURIComponent(e.message)}`); }
}));

shopifyRouter.use(authenticate);
shopifyRouter.get('/status', asyncHandler(async (_req, res) => res.json({ data: await svc.connectionStatus() })));
shopifyRouter.post('/connect', adminOnly, validate(z.object({ shopDomain: z.string().min(3), accessToken: z.string().min(10) })), asyncHandler(async (req, res) => {
  const r = await svc.connectWithToken(req.body.shopDomain, req.body.accessToken, req.user!.id);
  res.status(201).json({ data: { connected: true, shopDomain: r.store.shopDomain, webhooksRegistered: r.webhooks } });
}));
shopifyRouter.post('/auth/url', adminOnly, validate(z.object({ shopDomain: z.string().min(3) })), asyncHandler(async (req, res) =>
  res.json({ data: { url: svc.buildInstallUrl(req.body.shopDomain, req.user!.id) } })));
shopifyRouter.post('/disconnect', adminOnly, asyncHandler(async (req, res) => { await svc.disconnect(req.user!.id); res.json({ data: { disconnected: true } }); }));
shopifyRouter.post('/sync', managerUp, validate(z.object({ mode: z.enum(['initial', 'latest']).default('latest') })), asyncHandler(async (req, res) =>
  res.status(202).json({ data: await svc.startSync(req.body.mode, req.user!.id) })));
shopifyRouter.post('/sync/orders', managerUp, validate(z.object({ ids: z.array(z.string()).min(1).max(50) })), asyncHandler(async (req, res) =>
  res.json({ data: await svc.syncSelected(req.body.ids) })));
shopifyRouter.get('/sync/logs', asyncHandler(async (_req, res) =>
  res.json({ data: await prisma.shopifySyncLog.findMany({ orderBy: { startedAt: 'desc' }, take: 20 }) })));
