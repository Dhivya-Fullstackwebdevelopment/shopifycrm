import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { startRetryWorker } from './modules/webhooks/webhooks.service';

const app = createApp();
const server = app.listen(env.PORT, () => logger.info(`CRM API listening on :${env.PORT}`, { env: env.NODE_ENV }));
const worker = startRetryWorker();

process.on('unhandledRejection', (e) => logger.error('unhandledRejection', { err: String(e) }));
const shutdown = async () => { clearInterval(worker); server.close(); await prisma.$disconnect(); process.exit(0); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
