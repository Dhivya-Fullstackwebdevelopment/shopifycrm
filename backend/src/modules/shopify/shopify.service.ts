import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ShopifyStore } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { decrypt, encrypt } from '../../lib/crypto';
import { logger } from '../../lib/logger';
import { AppError } from '../../utils/http';
import { logActivity } from '../activity';
import { ShopifyClient } from './client';
import { upsertShopifyOrder } from './orderUpsert';

export const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
export const normalizeShop = (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const TOPICS = [['orders/create', 'create'], ['orders/updated', 'update'], ['orders/cancelled', 'cancelled']] as const;

export const getActiveStore = () => prisma.shopifyStore.findFirst({ where: { status: 'CONNECTED', accessTokenEnc: { not: null } }, orderBy: { connectedAt: 'desc' } });

export async function getClient(storeId?: string) {
  const store = storeId ? await prisma.shopifyStore.findUnique({ where: { id: storeId } }) : await getActiveStore();
  if (!store || store.status !== 'CONNECTED' || !store.accessTokenEnc) throw new AppError(409, 'No Shopify store is connected', 'SHOPIFY_NOT_CONNECTED');
  return { store, client: new ShopifyClient(store.shopDomain, decrypt(store.accessTokenEnc)) };
}

/** Public, token-free view of the connection. The access token never leaves the backend. */
export async function connectionStatus() {
  const store = await prisma.shopifyStore.findFirst({ orderBy: { connectedAt: 'desc' } });
  const configured = { oauth: !!(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET), webhookSecret: !!(env.SHOPIFY_WEBHOOK_SECRET ?? env.SHOPIFY_API_SECRET) };
  if (!store || store.status !== 'CONNECTED') return { connected: false, mode: 'demo' as const, configured, store: null };
  return { connected: true, mode: 'live' as const, configured, store: { id: store.id, shopDomain: store.shopDomain, scopes: store.scopes, connectedAt: store.connectedAt, lastSyncAt: store.lastSyncAt, webhooksRegistered: store.webhooksRegistered } };
}

export async function connectWithToken(shopInput: string, token: string, userId: string) {
  const shop = normalizeShop(shopInput);
  if (!SHOP_RE.test(shop)) throw new AppError(400, 'Shop domain must look like my-store.myshopify.com', 'VALIDATION_ERROR');
  const client = new ShopifyClient(shop, token, 1);
  const { data } = await client.request('GET', '/shop.json'); // proves the token works
  let scopes: string | null = null;
  try { scopes = (await new ShopifyClient(shop, token, 0).request('GET', `https://${shop}/admin/oauth/access_scopes.json`)).data.access_scopes.map((s: any) => s.handle).join(','); } catch { /* optional */ }
  const store = await prisma.shopifyStore.upsert({
    where: { shopDomain: shop },
    create: { shopDomain: shop, shopifyStoreId: String(data.shop.id), accessTokenEnc: encrypt(token), scopes, connectedById: userId },
    update: { shopifyStoreId: String(data.shop.id), accessTokenEnc: encrypt(token), scopes, status: 'CONNECTED', connectedById: userId, connectedAt: new Date() },
  });
  const webhooks = await registerWebhooks(store, token).catch((e) => { logger.warn('Webhook registration failed', { err: String(e) }); return false; });
  await logActivity({ userId, action: 'shopify.connected', entity: 'shopify', entityId: store.id, message: `Connected ${shop}` });
  return { store, webhooks };
}

export async function registerWebhooks(store: ShopifyStore, token: string) {
  if (!/^https:\/\//.test(env.APP_URL)) { logger.warn('APP_URL is not https; skipping webhook registration'); return false; }
  const client = new ShopifyClient(store.shopDomain, token);
  for (const [topic, path] of TOPICS) {
    try { await client.request('POST', '/webhooks.json', { body: { webhook: { topic, address: `${env.APP_URL}/api/webhooks/shopify/orders/${path}`, format: 'json' } } }); }
    catch (e: any) { if (!/already been taken|already exists/i.test(e.message)) throw e; }
  }
  await prisma.shopifyStore.update({ where: { id: store.id }, data: { webhooksRegistered: true } });
  return true;
}

export async function disconnect(userId: string) {
  const store = await getActiveStore();
  if (!store) throw new AppError(409, 'No Shopify store is connected', 'SHOPIFY_NOT_CONNECTED');
  try { // best effort: remove our webhook subscriptions
    const client = new ShopifyClient(store.shopDomain, decrypt(store.accessTokenEnc!), 1);
    const { data } = await client.request('GET', '/webhooks.json');
    for (const w of data.webhooks ?? []) if (String(w.address).startsWith(env.APP_URL)) await client.request('DELETE', `/webhooks/${w.id}.json`);
  } catch (e) { logger.warn('Could not remove webhooks on disconnect', { err: String(e) }); }
  await prisma.shopifyStore.update({ where: { id: store.id }, data: { status: 'DISCONNECTED', accessTokenEnc: null, webhooksRegistered: false } });
  await logActivity({ userId, action: 'shopify.disconnected', entity: 'shopify', entityId: store.id, message: `Disconnected ${store.shopDomain}. Orders were kept in the CRM.` });
}

// ---------- OAuth (public/custom distribution app) ----------
export function buildInstallUrl(shopInput: string, userId: string) {
  if (!env.SHOPIFY_API_KEY || !env.SHOPIFY_API_SECRET) throw new AppError(501, 'OAuth is not configured. Set SHOPIFY_API_KEY and SHOPIFY_API_SECRET, or connect with an Admin API access token.', 'NOT_CONFIGURED');
  const shop = normalizeShop(shopInput);
  if (!SHOP_RE.test(shop)) throw new AppError(400, 'Shop domain must look like my-store.myshopify.com', 'VALIDATION_ERROR');
  const state = jwt.sign({ shop, userId, n: crypto.randomBytes(8).toString('hex') }, env.JWT_ACCESS_SECRET, { expiresIn: '10m' });
  const redirect = `${env.APP_URL}/api/shopify/auth/callback`;
  return `https://${shop}/admin/oauth/authorize?client_id=${env.SHOPIFY_API_KEY}&scope=${encodeURIComponent(env.SHOPIFY_SCOPES)}&redirect_uri=${encodeURIComponent(redirect)}&state=${state}`;
}
/** Shopify signs OAuth callbacks: hmac = HMAC-SHA256 of the sorted query string (without hmac) with the API secret. */
export function verifyOAuthHmac(query: Record<string, string>, secret: string) {
  const { hmac, ...rest } = query;
  if (!hmac) return false;
  const msg = Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join('&');
  const digest = crypto.createHmac('sha256', secret).update(msg).digest('hex');
  return digest.length === hmac.length && crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(hmac));
}
export async function completeOAuth(query: Record<string, string>) {
  if (!env.SHOPIFY_API_KEY || !env.SHOPIFY_API_SECRET) throw new AppError(501, 'OAuth not configured', 'NOT_CONFIGURED');
  if (!verifyOAuthHmac(query, env.SHOPIFY_API_SECRET)) throw new AppError(400, 'Invalid OAuth signature', 'BAD_HMAC');
  let st: any;
  try { st = jwt.verify(query.state, env.JWT_ACCESS_SECRET); } catch { throw new AppError(400, 'Invalid or expired OAuth state', 'BAD_STATE'); }
  if (st.shop !== normalizeShop(query.shop)) throw new AppError(400, 'Shop mismatch', 'BAD_STATE');
  const res = await fetch(`https://${st.shop}/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: env.SHOPIFY_API_KEY, client_secret: env.SHOPIFY_API_SECRET, code: query.code }) });
  if (!res.ok) throw new AppError(502, 'Shopify refused the authorization code', 'SHOPIFY_ERROR');
  const { access_token } = (await res.json()) as { access_token: string };
  return connectWithToken(st.shop, access_token, st.userId);
}

// ---------- Create order in Shopify ----------
/**
 * Uses REST `POST /orders.json` (Admin API). Limitations (documented in README):
 *  - needs write_orders; creates the order record without charging a payment method (financial_status is set explicitly)
 *  - inventory is bypassed (inventory_behaviour=bypass) and no customer email is sent
 *  - taxes are passed as a single custom tax line; discounts as a fixed-amount discount code
 *  - lines without a Shopify variant are created as custom line items
 */
export async function createShopifyOrder(store: ShopifyStore, a: { input: any; totals: { items: any[]; subtotal: number; total: number }; customer: { name: string; email: string | null; phone: string | null; shopifyCustomerId: string | null } }) {
  const { client } = await getClient(store.id);
  const [first, ...rest] = a.customer.name.split(' ');
  const variantIds = a.input.items.map((i: any) => i.variantId).filter(Boolean);
  const variants = variantIds.length ? await prisma.productVariant.findMany({ where: { id: { in: variantIds } }, include: { product: true } }) : [];
  const vmap = new Map(variants.map((v) => [v.id, v]));
  const adr = (x?: any) => x ? { name: x.name, address1: x.line1, address2: x.line2, city: x.city, province: x.province, zip: x.zip, country: x.country, phone: x.phone } : undefined;
  const order: any = {
    email: a.customer.email ?? undefined, currency: a.input.currency, note: a.input.notes, tags: a.input.tags.join(','),
    financial_status: a.input.paymentStatus === 'PAID' ? 'paid' : 'pending', send_receipt: false, send_fulfillment_receipt: false, inventory_behaviour: 'bypass',
    customer: a.customer.shopifyCustomerId ? { id: Number(a.customer.shopifyCustomerId) } : { first_name: first, last_name: rest.join(' ') || undefined, email: a.customer.email ?? undefined, phone: a.customer.phone ?? undefined },
    line_items: a.totals.items.map((i: any) => {
      const v = i.variantId ? vmap.get(i.variantId) : null;
      return v?.shopifyVariantId ? { variant_id: Number(v.shopifyVariantId), quantity: i.quantity, price: i.unitPrice.toFixed(2) } : { title: i.productName, sku: i.sku, quantity: i.quantity, price: i.unitPrice.toFixed(2) };
    }),
    shipping_address: adr(a.input.shippingAddress), billing_address: adr(a.input.billingAddress),
    shipping_lines: a.input.shipping > 0 ? [{ title: 'Shipping', price: a.input.shipping.toFixed(2), code: 'CRM' }] : undefined,
    tax_lines: a.input.tax > 0 ? [{ title: 'Tax', price: a.input.tax.toFixed(2), rate: 0 }] : undefined,
    discount_codes: a.input.discount > 0 ? [{ code: 'CRM-DISCOUNT', amount: a.input.discount.toFixed(2), type: 'fixed_amount' }] : undefined,
    note_attributes: a.input.idempotencyKey ? [{ name: 'crm_idempotency_key', value: a.input.idempotencyKey }] : undefined,
    source_name: 'crm',
  };
  const { data } = await client.request('POST', '/orders.json', { body: { order } });
  return data.order;
}

// ---------- Sync ----------
export async function syncProducts(storeId: string) {
  const { client } = await getClient(storeId);
  let n = 0;
  for await (const page of client.paginate('/products.json', 'products', { fields: 'id,title,vendor,status,variants' })) {
    for (const p of page) {
      const prod = await prisma.product.upsert({ where: { storeId_shopifyProductId: { storeId, shopifyProductId: String(p.id) } }, create: { storeId, shopifyProductId: String(p.id), title: p.title, vendor: p.vendor, status: p.status }, update: { title: p.title, vendor: p.vendor, status: p.status } });
      for (const v of p.variants ?? []) {
        await prisma.productVariant.upsert({ where: { productId_shopifyVariantId: { productId: prod.id, shopifyVariantId: String(v.id) } }, create: { productId: prod.id, shopifyVariantId: String(v.id), title: v.title, sku: v.sku || null, price: v.price }, update: { title: v.title, sku: v.sku || null, price: v.price } });
      }
      n++;
    }
  }
  return n;
}

/** Starts a sync in the background and returns the log row immediately so the UI can poll it. */
export async function startSync(mode: 'initial' | 'latest', userId: string) {
  const { store } = await getClient();
  const running = await prisma.shopifySyncLog.findFirst({ where: { storeId: store.id, status: 'RUNNING', startedAt: { gt: new Date(Date.now() - 30 * 60_000) } } });
  if (running) throw new AppError(409, 'A sync is already running', 'SYNC_RUNNING');
  const log = await prisma.shopifySyncLog.create({ data: { storeId: store.id, type: mode } });
  setImmediate(() => runSync(store.id, log.id, mode).catch((e) => logger.error('sync crashed', { err: String(e) })));
  await logActivity({ userId, action: 'shopify.sync_started', entity: 'shopify', entityId: log.id, message: `Started ${mode} order sync` });
  return log;
}

async function runSync(storeId: string, logId: string, mode: 'initial' | 'latest') {
  const started = new Date();
  const c = { fetched: 0, created: 0, updated: 0, skipped: 0, failed: 0 };
  try {
    const { client, store } = await getClient(storeId);
    await syncProducts(storeId).catch((e) => logger.warn('product sync failed', { err: String(e) }));
    const query: Record<string, string | undefined> = { status: 'any' };
    if (mode === 'latest' && store.lastSyncAt) query.updated_at_min = new Date(store.lastSyncAt.getTime() - 5 * 60_000).toISOString();
    for await (const page of client.paginate('/orders.json', 'orders', query)) {
      for (const o of page) {
        c.fetched++;
        try {
          const r = await upsertShopifyOrder(storeId, o);
          if (r.skippedStale) c.skipped++; else if (r.created) c.created++; else c.updated++;
        } catch (e) { c.failed++; logger.warn('order sync failed', { id: o.id, err: String(e) }); }
      }
      await prisma.shopifySyncLog.update({ where: { id: logId }, data: c });
    }
    await prisma.shopifySyncLog.update({ where: { id: logId }, data: { ...c, status: 'COMPLETED', finishedAt: new Date() } });
    await prisma.shopifyStore.update({ where: { id: storeId }, data: { lastSyncAt: started } });
  } catch (e: any) {
    await prisma.shopifySyncLog.update({ where: { id: logId }, data: { ...c, status: 'FAILED', error: String(e.message ?? e).slice(0, 500), finishedAt: new Date() } });
  }
}

/** Sync a specific set of CRM orders from Shopify (max 50 per call). */
export async function syncSelected(ids: string[]) {
  const orders = await prisma.order.findMany({ where: { id: { in: ids }, shopifyOrderId: { not: null }, storeId: { not: null } } });
  const out = { requested: ids.length, synced: 0, failed: 0, skipped: ids.length - orders.length };
  for (const o of orders) {
    try {
      const { client, store } = await getClient(o.storeId!);
      const { data } = await client.request('GET', `/orders/${o.shopifyOrderId}.json`, { query: { status: 'any' } });
      await upsertShopifyOrder(store.id, data.order);
      out.synced++;
    } catch { out.failed++; }
  }
  return out;
}
