import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './modules/auth/auth.routes';
import { usersRouter } from './modules/users/users.routes';
import { ordersRouter } from './modules/orders/orders.routes';
import { customersRouter } from './modules/customers/customers.routes';
import { productsRouter } from './modules/products/products.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { importsRouter } from './modules/imports/imports.routes';
import { shopifyRouter } from './modules/shopify/shopify.routes';
import { webhooksRouter } from './modules/webhooks/webhooks.routes';
import { aiRouter } from './modules/ai/ai.routes';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  const origins = env.CORS_ORIGINS.split(',').map((s) => s.trim());
  app.use(cors({ origin: origins, credentials: true }));

  // Webhooks first: they need the RAW body for HMAC verification, so they must run before express.json().
  app.use('/api/webhooks', webhooksRouter);

  app.use(express.json({ limit: '1mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === 'test' ? 10000 : 600, standardHeaders: true, legacyHeaders: false }));

  app.get('/health', async (_req, res) => {
    try { await prisma.$queryRaw`SELECT 1`; res.json({ status: 'ok', db: 'up', time: new Date().toISOString() }); }
    catch { res.status(503).json({ status: 'degraded', db: 'down' }); }
  });
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/customers', customersRouter);
  app.use('/api/products', productsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/imports', importsRouter);
  app.use('/api/shopify', shopifyRouter);
  app.use('/api/ai', aiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
