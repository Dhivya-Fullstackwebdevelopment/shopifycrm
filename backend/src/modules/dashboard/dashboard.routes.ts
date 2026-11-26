import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/http';
import * as d from './dashboard.service';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate, validate(d.rangeSchema, 'query'));
dashboardRouter.get('/stats', asyncHandler(async (req, res) => res.json({ data: await d.stats(req.query as any) })));
dashboardRouter.get('/revenue', asyncHandler(async (req, res) => res.json({ data: await d.series(req.query as any) })));
dashboardRouter.get('/orders-chart', asyncHandler(async (req, res) => res.json({ data: await d.series(req.query as any) })));
dashboardRouter.get('/status-distribution', asyncHandler(async (req, res) => res.json({ data: await d.statusDistribution(req.query as any) })));
dashboardRouter.get('/top-products', asyncHandler(async (req, res) => res.json({ data: await d.topProducts(req.query as any) })));
dashboardRouter.get('/recent', asyncHandler(async (_req, res) => res.json({ data: await d.recent() })));
