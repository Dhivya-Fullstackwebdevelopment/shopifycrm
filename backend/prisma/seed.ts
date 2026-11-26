import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const rnd = (a: number, b: number) => Math.floor(Math.random() * (b - a + 1)) + a;
const pick = <T,>(a: T[]) => a[rnd(0, a.length - 1)];

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@crm.local').toLowerCase();
  const pw = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345';
  const users = [
    { email, name: 'Admin', role: 'ADMIN' as const, pw },
    { email: 'manager@crm.local', name: 'Maya Manager', role: 'MANAGER' as const, pw: 'Manager@12345' },
    { email: 'staff@crm.local', name: 'Sam Staff', role: 'STAFF' as const, pw: 'Staff@12345' },
  ];
  for (const u of users) await prisma.user.upsert({ where: { email: u.email }, update: {}, create: { email: u.email, name: u.name, role: u.role, passwordHash: await bcrypt.hash(u.pw, 12) } });
  console.log(`Users ready. Admin: ${email}`);

  if (process.env.SEED_DEMO_DATA === 'false' || (await prisma.order.count()) > 0) return;
  // Demo data: clearly source=CRM, not connected to any Shopify store.
  const catalog = [['Cotton Kurta', 'KUR', 1499], ['Silk Scarf', 'SCF', 899], ['Leather Wallet', 'WAL', 1299], ['Handloom Saree', 'SAR', 5999], ['Brass Lamp', 'LMP', 2499], ['Herbal Tea Box', 'TEA', 449], ['Wooden Sandals', 'SND', 1099], ['Block Print Cushion', 'CSH', 699]] as const;
  for (const [title, code, price] of catalog) await prisma.product.create({ data: { title, vendor: 'Demo Store', variants: { create: [{ title: 'Default', sku: `${code}-001`, price }, { title: 'Large', sku: `${code}-002`, price: price + 200 }] } } });
  const products = await prisma.product.findMany({ include: { variants: true } });
  const names = ['Asha Raman', 'Karthik Subramanian', 'Priya Nair', 'Rahul Verma', 'Meera Iyer', 'Vikram Singh', 'Divya Menon', 'Arjun Das', 'Lakshmi Pillai', 'Sanjay Kumar', 'Nisha Patel', 'Ganesh Babu'];
  const cities = ['Chennai', 'Salem', 'Coimbatore', 'Bengaluru', 'Mumbai', 'Hyderabad'];
  for (const n of names) await prisma.customer.create({ data: { name: n, email: `${n.toLowerCase().replace(/ /g, '.')}@example.com`, phone: `98${rnd(10000000, 99999999)}` } });
  const customers = await prisma.customer.findMany();
  for (let i = 0; i < 90; i++) {
    const c = pick(customers); const lines = Array.from({ length: rnd(1, 3) }, () => { const p = pick(products); const v = pick(p.variants); const q = rnd(1, 3); const unit = Number(v.price); return { productId: p.id, variantId: v.id, productName: p.title, variantTitle: v.title, sku: v.sku, quantity: q, unitPrice: unit, total: q * unit }; });
    const subtotal = lines.reduce((s, l) => s + l.total, 0); const tax = Math.round(subtotal * 0.05); const shipping = subtotal > 2000 ? 0 : 60;
    const age = rnd(0, 45); const cancelled = Math.random() < 0.06; const fulfilled = !cancelled && age > 4 && Math.random() < 0.75;
    const addr = await prisma.address.create({ data: { customerId: c.id, name: c.name, line1: `${rnd(1, 99)} Main Road`, city: pick(cities), province: 'TN', zip: `${rnd(600001, 641999)}`, country: 'India' } });
    await prisma.order.create({ data: { orderNumber: `CRM-${1000 + i}`, customerId: c.id, customerName: c.name, customerEmail: c.email, customerPhone: c.phone, orderDate: new Date(Date.now() - age * 86_400_000 - rnd(0, 80_000_000)), currency: 'INR', subtotal, tax, shipping, total: subtotal + tax + shipping, status: cancelled ? 'CANCELLED' : fulfilled ? 'CLOSED' : 'OPEN', paymentStatus: cancelled ? 'VOIDED' : Math.random() < 0.8 ? 'PAID' : 'PENDING', fulfillmentStatus: fulfilled ? 'FULFILLED' : 'UNFULFILLED', source: 'CRM', shippingAddressId: addr.id, billingAddressId: addr.id, tags: Math.random() < 0.15 ? ['vip'] : [], items: { create: lines } } });
  }
  console.log('Seeded demo products, customers and 90 demo orders (source=CRM).');
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
