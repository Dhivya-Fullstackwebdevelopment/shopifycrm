import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

export async function logActivity(a: { userId?: string | null; action: string; entity: string; entityId?: string | null; orderId?: string | null; message: string; meta?: Prisma.InputJsonValue }) {
  try {
    await prisma.activityLog.create({ data: { userId: a.userId ?? null, action: a.action, entity: a.entity, entityId: a.entityId ?? null, orderId: a.orderId ?? null, message: a.message, meta: a.meta } });
  } catch { /* activity logging must never break a business flow */ }
}
