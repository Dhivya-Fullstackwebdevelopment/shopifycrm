import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { signAccess } from '../../src/middleware/auth';

export const app = createApp();
export const api = () => request(app);
export async function reset() {
  await prisma.$executeRawUnsafe('TRUNCATE "AIMessage","AIConversation","ActivityLog","OrderNote","ImportRowError","ImportJob","WebhookEvent","ShopifySyncLog","OrderItem","Order","Address","ProductVariant","Product","Customer","ShopifyStore","User" RESTART IDENTITY CASCADE');
}
export async function makeUser(role: 'ADMIN' | 'MANAGER' | 'STAFF' = 'ADMIN', email = `${role.toLowerCase()}@t.io`) {
  const u = await prisma.user.create({ data: { email, name: role, role, passwordHash: await bcrypt.hash('Passw0rd!', 4) } });
  return { user: u, auth: { Authorization: `Bearer ${signAccess(u)}` } };
}
export const orderBody = (over: any = {}) => ({ customer: { name: 'Asha Raman', email: 'asha@x.com' }, items: [{ productName: 'Kurta', quantity: 2, unitPrice: 100 }], pushToShopify: false, ...over });
