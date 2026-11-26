import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/http';
import * as ai from './ai.service';

const limiter = rateLimit({
    windowMs: 60_000,
    limit: env.NODE_ENV === 'test' ? 1000 : 20,
    keyGenerator: (req) => req.user?.id ?? (req.ip ? ipKeyGenerator(req.ip) : 'anon'),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'AI request limit reached. Please wait a minute.' } }
});
export const aiRouter = Router();
aiRouter.use(authenticate, limiter);
aiRouter.get('/status', (_req, res) => res.json({ data: { configured: ai.aiConfigured(), model: ai.aiConfigured() ? env.OPENAI_MODEL : null } }));
aiRouter.post('/chat', validate(z.object({ message: z.string().trim().min(1).max(500), conversationId: z.string().optional() })), asyncHandler(async (req, res) => res.json({ data: await ai.chat(req.user!.id, req.body.message, req.body.conversationId) })));
aiRouter.post('/order-summary', validate(z.object({ orderId: z.string() })), asyncHandler(async (req, res) => res.json({ data: await ai.orderSummary(req.body.orderId) })));
aiRouter.get('/insights', asyncHandler(async (_req, res) => res.json({ data: await ai.insights() })));
aiRouter.post('/search', validate(z.object({ query: z.string().trim().min(1).max(300) })), asyncHandler(async (req, res) => res.json(await ai.aiSearch(req.body.query).then((r) => ({ data: r.data, meta: { ...r.meta, interpretedBy: r.interpretedBy, filters: r.filters } })))));
