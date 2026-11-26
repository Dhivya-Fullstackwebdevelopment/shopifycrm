import { beforeEach, describe, expect, it } from 'vitest';
import { api, makeUser, orderBody, reset } from './helpers';
import { prisma } from '../../src/lib/prisma';

beforeEach(reset);

describe('auth', () => {
  it('logs in, rejects bad credentials and protects routes', async () => {
    const { user } = await makeUser('ADMIN');
    const ok = await api().post('/api/auth/login').send({ email: user.email, password: 'Passw0rd!' });
    expect(ok.status).toBe(200); expect(ok.body.data.accessToken).toBeTruthy(); expect(ok.body.data.user.passwordHash).toBeUndefined();
    expect((await api().post('/api/auth/login').send({ email: user.email, password: 'nope' })).status).toBe(401);
    expect((await api().get('/api/orders')).status).toBe(401);
    expect((await api().get('/api/auth/me').set('Authorization', `Bearer ${ok.body.data.accessToken}`)).body.data.email).toBe(user.email);
  });
  it('enforces roles on the server', async () => {
    const staff = await makeUser('STAFF');
    expect((await api().post('/api/orders/bulk-delete').set(staff.auth).send({ ids: ['x'] })).status).toBe(403);
    expect((await api().get('/api/users').set(staff.auth)).status).toBe(403);
  });
});

describe('orders', () => {
  it('creates CRM-only order, computes totals server-side and is idempotent', async () => {
    const { auth } = await makeUser();
    const body = orderBody({ tax: 10, shipping: 5, discount: 20, idempotencyKey: 'key-12345678' });
    const a = await api().post('/api/orders').set(auth).send(body);
    expect(a.status).toBe(201); expect(Number(a.body.data.total)).toBe(195); expect(a.body.data.source).toBe('CRM'); expect(a.body.data.shopifyOrderId).toBeNull();
    const b = await api().post('/api/orders').set(auth).send(body);
    expect(b.status).toBe(200); expect(b.body.meta.duplicate).toBe(true); expect(b.body.data.id).toBe(a.body.data.id);
    expect(await prisma.order.count()).toBe(1);
  });
  it('validates input on the backend', async () => {
    const { auth } = await makeUser();
    const r = await api().post('/api/orders').set(auth).send(orderBody({ items: [{ productName: 'x', quantity: 0, unitPrice: -1 }] }));
    expect(r.status).toBe(400); expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('does NOT create a local order when Shopify creation fails', async () => {
    const { auth, user } = await makeUser();
    const { encrypt } = await import('../../src/lib/crypto');
    await prisma.shopifyStore.create({ data: { shopDomain: 'demo.myshopify.com', accessTokenEnc: encrypt('tok'), connectedById: user.id } });
    const { vi } = await import('vitest');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ errors: { base: ['bad'] } }), { status: 422 }));
    const r = await api().post('/api/orders').set(auth).send(orderBody({ pushToShopify: true }));
    expect(r.status).toBe(422); expect(await prisma.order.count()).toBe(0);
    vi.restoreAllMocks();
  });
  it('searches, filters, sorts and paginates on the server', async () => {
    const { auth } = await makeUser();
    for (let i = 0; i < 25; i++) await api().post('/api/orders').set(auth).send(orderBody({ customer: { name: i % 2 ? 'Beta Buyer' : 'Alpha Buyer', email: `c${i}@x.com` }, items: [{ productName: i === 3 ? 'Special Lamp' : 'Kurta', quantity: 1, unitPrice: 100 + i }], paymentStatus: i % 5 === 0 ? 'PAID' : 'PENDING' }));
    const page = await api().get('/api/orders?pageSize=10&page=3&sortBy=total&sortDir=asc').set(auth);
    expect(page.body.data).toHaveLength(5); expect(page.body.meta.total).toBe(25);
    expect((await api().get('/api/orders?q=alpha').set(auth)).body.meta.total).toBe(13);
    expect((await api().get('/api/orders?q=special%20lamp').set(auth)).body.meta.total).toBe(1);
    expect((await api().get('/api/orders?paymentStatus=PAID').set(auth)).body.meta.total).toBe(5);
    expect((await api().get('/api/orders?minTotal=120').set(auth)).body.meta.total).toBe(5);
    expect((await api().get('/api/orders?pageSize=500').set(auth)).status).toBe(400);
  });
  it('bulk soft-deletes, restores, and only admins can purge', async () => {
    const admin = await makeUser('ADMIN'); const mgr = await makeUser('MANAGER');
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await api().post('/api/orders').set(admin.auth).send(orderBody({ customer: { name: 'A', email: `a${i}@x.com` } }))).body.data.id);
    const del = await api().post('/api/orders/bulk-delete').set(mgr.auth).send({ ids: ids.slice(0, 3), reason: 'test' });
    expect(del.body.data).toMatchObject({ requested: 3, affected: 3 });
    expect((await api().get('/api/orders').set(admin.auth)).body.meta.total).toBe(1);
    expect((await api().get('/api/orders?view=trash').set(admin.auth)).body.meta.total).toBe(3);
    expect((await api().post('/api/orders/bulk-delete').set(mgr.auth).send({ ids: ids.slice(0, 3) })).body.data.affected).toBe(0);
    expect((await api().post('/api/orders/bulk-purge').set(mgr.auth).send({ ids })).status).toBe(403);
    expect((await api().post('/api/orders/bulk-restore').set(mgr.auth).send({ ids: [ids[0]] })).body.data.affected).toBe(1);
    expect((await api().post('/api/orders/bulk-delete').set(mgr.auth).send({ filter: { q: 'A' } })).body.data.affected).toBe(2);
    expect((await api().post('/api/orders/bulk-purge').set(admin.auth).send({ filter: { view: 'trash' } })).body.data.affected).toBeGreaterThan(0);
  });
});

describe('bulk import', () => {
  const csv = 'Order Number,Customer Name,Email,Product,Qty,Price\nI-1,Asha,a@x.com,Kurta,2,100\nI-1,Asha,a@x.com,Scarf,1,50\nI-2,Bob,bad-email,Kurta,1,100\nI-3,Cy,c@x.com,Kurta,-1,100\n';
  it('uploads, previews, imports valid rows, reports errors and skips duplicates on re-run', async () => {
    const { auth } = await makeUser();
    const up = await api().post('/api/imports/upload').set(auth).attach('file', Buffer.from(csv), 'o.csv');
    expect(up.status).toBe(201); expect(up.body.data.totalRows).toBe(4);
    const { jobId, suggestedMapping } = up.body.data;
    const pv = await api().post('/api/imports/preview').set(auth).send({ jobId, mapping: suggestedMapping, duplicateMode: 'skip' });
    expect(pv.body.data).toMatchObject({ validRows: 2, invalidRows: 2 });
    expect((await api().post('/api/imports/confirm').set(auth).send({ jobId })).status).toBe(202);
    let st: any; for (let i = 0; i < 50; i++) { st = (await api().get(`/api/imports/${jobId}/status`).set(auth)).body.data; if (st.status === 'COMPLETED') break; await new Promise((r) => setTimeout(r, 100)); }
    expect(st).toMatchObject({ status: 'COMPLETED', importedCount: 1, failedCount: 2 });
    expect(await prisma.order.count()).toBe(1);
    expect((await api().get(`/api/imports/${jobId}/report?type=errors`).set(auth)).text).toContain('Invalid email');
    const up2 = await api().post('/api/imports/upload').set(auth).attach('file', Buffer.from(csv), 'o.csv');
    const j2 = up2.body.data.jobId;
    await api().post('/api/imports/confirm').set(auth).send({ jobId: j2, mapping: up2.body.data.suggestedMapping, duplicateMode: 'skip' });
    await new Promise((r) => setTimeout(r, 800));
    expect(await prisma.order.count()).toBe(1);
  });
  it('rejects wrong file types', async () => {
    const { auth } = await makeUser();
    expect((await api().post('/api/imports/upload').set(auth).attach('file', Buffer.from('x'), 'x.exe')).status).toBe(400);
  });
});
