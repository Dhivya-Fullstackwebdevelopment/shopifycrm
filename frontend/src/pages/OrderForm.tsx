import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Plus, Search, Trash2 } from 'lucide-react';
import { orderService } from '../services/orderService';
import { customerService, shopifyService } from '../services/crmService';
import { errMsg } from '../services/api';
import { useDebounce } from '../hooks/useDebounce';
import { Button, Card, Field, Input, PageHeader, Select } from '../components/ui';
import { human, money, uuid } from '../utils/format';

const num = (label: string) => z.preprocess((v) => (v === '' || v === null ? undefined : Number(v)), z.number({ required_error: `${label} is required`, invalid_type_error: `${label} must be a number` }));
const addr = z.object({ name: z.string().optional(), line1: z.string().optional(), city: z.string().optional(), province: z.string().optional(), zip: z.string().optional(), country: z.string().optional(), phone: z.string().optional() });
const schema = z.object({
  customerMode: z.enum(['existing', 'new']), customerId: z.string().optional(),
  customer: z.object({ name: z.string().optional(), email: z.string().optional(), phone: z.string().optional() }),
  shippingAddress: addr, billingAddress: addr, sameBilling: z.boolean(),
  items: z.array(z.object({ productId: z.string().optional(), variantId: z.string().optional(), productName: z.string().trim().min(1, 'Product name required'), sku: z.string().optional(), quantity: num('Quantity').pipe(z.number().int('Whole number').positive('Min 1')), unitPrice: num('Price').pipe(z.number().min(0, 'Cannot be negative')), discount: num('Discount').pipe(z.number().min(0)).default(0) })).min(1, 'Add at least one item'),
  discount: num('Discount').pipe(z.number().min(0)).default(0), tax: num('Tax').pipe(z.number().min(0)).default(0), shipping: num('Shipping').pipe(z.number().min(0)).default(0),
  currency: z.string().length(3), paymentStatus: z.enum(['PENDING', 'PAID']), notes: z.string().max(2000).optional(), tags: z.string().optional(), pushToShopify: z.boolean(),
}).superRefine((v, ctx) => {
  if (v.customerMode === 'existing' && !v.customerId) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'Select a customer' });
  if (v.customerMode === 'new') {
    if (!v.customer.name?.trim()) ctx.addIssue({ code: 'custom', path: ['customer', 'name'], message: 'Name required' });
    if (!v.customer.email || !z.string().email().safeParse(v.customer.email).success) ctx.addIssue({ code: 'custom', path: ['customer', 'email'], message: 'Valid email required' });
  }
});
type F = z.input<typeof schema>; type Out = z.output<typeof schema>;
const cleanAddr = (a: any) => { const e = Object.fromEntries(Object.entries(a).filter(([, v]) => v)); return Object.keys(e).length ? e : undefined; };

export default function OrderForm() {
  const { id } = useParams(); const edit = !!id; const nav = useNavigate(); const qc = useQueryClient();
  const idem = useRef(uuid());
  const status = useQuery({ queryKey: ['shopify-status'], queryFn: shopifyService.status });
  const existing = useQuery({ queryKey: ['order', id], queryFn: () => orderService.get(id!), enabled: edit });
  const form = useForm<F, unknown, Out>({ resolver: zodResolver(schema), defaultValues: { customerMode: 'existing', customer: {}, shippingAddress: {}, billingAddress: {}, sameBilling: true, items: [{ productName: '', quantity: 1, unitPrice: 0, discount: 0 }], discount: 0, tax: 0, shipping: 0, currency: 'INR', paymentStatus: 'PENDING', pushToShopify: false } });
  const { register, control, handleSubmit, setValue, reset, formState: { errors, isSubmitting } } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const w = useWatch({ control }) as F;
  const live = !!status.data?.connected;
  useEffect(() => { if (live && !edit) setValue('pushToShopify', true); }, [live, edit, setValue]);

  // customer search
  const [cq, setCq] = useState(''); const dcq = useDebounce(cq);
  const customers = useQuery({ queryKey: ['cust-search', dcq], queryFn: () => customerService.list({ q: dcq, pageSize: 8 }) });
  const [picked, setPicked] = useState('');
  // product search per row
  const [pq, setPq] = useState(''); const dpq = useDebounce(pq); const [pRow, setPRow] = useState<number | null>(null);
  const products = useQuery({ queryKey: ['prod-search', dpq], queryFn: () => orderService.products(dpq), enabled: pRow !== null });

  useEffect(() => { if (existing.data) { const o = existing.data; reset({ ...form.getValues(), notes: o.notes ?? '', tags: o.tags.join(', '), paymentStatus: (o.paymentStatus === 'PAID' ? 'PAID' : 'PENDING') as any, shippingAddress: (o.shippingAddress ?? {}) as any, billingAddress: (o.billingAddress ?? {}) as any, sameBilling: false }); } }, [existing.data]); // eslint-disable-line

  const totals = useMemo(() => {
    const sub = (w.items ?? []).reduce((s, i) => s + Math.max(0, (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0) - (Number(i.discount) || 0)), 0);
    return { sub, total: sub - (Number(w.discount) || 0) + (Number(w.tax) || 0) + (Number(w.shipping) || 0) };
  }, [w]);

  const save = useMutation({
    mutationFn: async (v: Out) => {
      if (edit) return { data: await orderService.update(id!, { notes: v.notes || null, tags: (v.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean), paymentStatus: v.paymentStatus, shippingAddress: cleanAddr(v.shippingAddress), billingAddress: cleanAddr(v.billingAddress) }), meta: { duplicate: false, shopify: false } };
      return orderService.create({
        ...(v.customerMode === 'existing' ? { customerId: v.customerId } : { customer: { name: v.customer.name, email: v.customer.email, phone: v.customer.phone || undefined } }),
        shippingAddress: cleanAddr(v.shippingAddress), billingAddress: v.sameBilling ? cleanAddr(v.shippingAddress) : cleanAddr(v.billingAddress),
        items: v.items.map((i) => ({ ...i, productId: i.productId || undefined, variantId: i.variantId || undefined, sku: i.sku || undefined })),
        discount: v.discount, tax: v.tax, shipping: v.shipping, currency: v.currency, paymentStatus: v.paymentStatus, notes: v.notes || undefined,
        tags: (v.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean), idempotencyKey: idem.current, pushToShopify: v.pushToShopify,
      });
    },
    onSuccess: (r) => { toast.success(edit ? 'Order updated' : r.meta.duplicate ? 'This order was already created' : r.meta.shopify ? 'Order created in Shopify and saved to the CRM' : 'Order created in the CRM (not sent to Shopify)'); qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['d-stats'] }); nav(`/orders/${r.data.id}`); },
    onError: (e) => toast.error(errMsg(e), { duration: 7000 }),
  });
  const Err = ({ m }: { m?: string }) => (m ? <span className="mt-1 block text-xs text-red-600">{m}</span> : null);
  const A = (p: 'shippingAddress' | 'billingAddress') => (<div className="grid gap-3 sm:grid-cols-2"><Input placeholder="Name" {...register(`${p}.name`)} /><Input placeholder="Phone" {...register(`${p}.phone`)} /><Input className="sm:col-span-2" placeholder="Address line" {...register(`${p}.line1`)} /><Input placeholder="City" {...register(`${p}.city`)} /><Input placeholder="State / province" {...register(`${p}.province`)} /><Input placeholder="PIN / ZIP" {...register(`${p}.zip`)} /><Input placeholder="Country" {...register(`${p}.country`)} /></div>);

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
      <PageHeader title={edit ? `Edit order ${existing.data?.orderNumber ?? ''}` : 'Create order'} subtitle={edit ? 'Edits change the CRM record only. Line items are read-only after creation.' : undefined} actions={<><Link to={edit ? `/orders/${id}` : '/orders'} className="btn-secondary">Cancel</Link><Button type="submit" loading={isSubmitting || save.isPending}>{edit ? 'Save changes' : 'Create order'}</Button></>} />
      {!edit && <div className={`mb-4 rounded-lg border px-4 py-3 text-sm ${live ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
        {live ? <label className="flex items-center gap-2 font-semibold"><input type="checkbox" {...register('pushToShopify')} />Create this order in Shopify ({status.data?.store?.shopDomain}) and save it here</label> : <><b>Demo mode.</b> Shopify isn’t connected, so this order will be saved in the CRM only (source “CRM”) and never sent to Shopify.</>}
        {live && <p className="mt-1 text-xs font-normal">If Shopify rejects the order, nothing is saved locally. Double-clicking is safe: submissions carry an idempotency key.</p>}</div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {!edit && <Card title="Customer"><div className="space-y-3 p-4">
            <div className="flex gap-4 text-sm font-semibold">{(['existing', 'new'] as const).map((m) => <label key={m} className="flex items-center gap-2"><input type="radio" value={m} {...register('customerMode')} />{m === 'existing' ? 'Existing customer' : 'New customer'}</label>)}</div>
            {w.customerMode === 'existing' ? <div>
              <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-400" /><Input className="!pl-9" placeholder="Search customers by name, email or phone" value={cq} onChange={(e) => setCq(e.target.value)} /></div>
              <ul className="mt-2 max-h-44 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-200 dark:divide-ink-800 dark:border-ink-700">{customers.data?.data.map((c) => <li key={c.id}><button type="button" onClick={() => { setValue('customerId', c.id, { shouldValidate: true }); setPicked(`${c.name} · ${c.email ?? ''}`); }} className={`flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-ink-50 dark:hover:bg-ink-800 ${w.customerId === c.id ? 'bg-brand-50 dark:bg-brand-900/30' : ''}`}><span className="font-semibold">{c.name}</span><span className="text-ink-500">{c.email}</span></button></li>)}{customers.data && !customers.data.data.length && <li className="px-3 py-3 text-sm text-ink-500">No customers found. Choose “New customer”.</li>}</ul>
              {picked && <p className="mt-2 text-sm text-brand-700 dark:text-brand-300">Selected: <b>{picked}</b></p>}<Err m={errors.customerId?.message} /></div> :
              <div className="grid gap-3 sm:grid-cols-3"><Field label="Name" error={errors.customer?.name?.message}><Input {...register('customer.name')} /></Field><Field label="Email" error={errors.customer?.email?.message}><Input type="email" {...register('customer.email')} /></Field><Field label="Phone"><Input {...register('customer.phone')} /></Field></div>}
          </div></Card>}
          {!edit && <Card title="Products" action={<Button type="button" variant="secondary" className="!py-1" onClick={() => append({ productName: '', quantity: 1, unitPrice: 0, discount: 0 } as any)}><Plus className="h-4 w-4" />Add item</Button>}>
            <div className="divide-y divide-ink-100 dark:divide-ink-800">{fields.map((fl, i) => (
              <div key={fl.id} className="space-y-2 p-4">
                <div className="relative"><Input placeholder="Search catalog or type a product name" {...register(`items.${i}.productName`, { onChange: (e) => { setPq(e.target.value); setPRow(i); } })} onFocus={() => { setPRow(i); setPq(w.items?.[i]?.productName ?? ''); }} autoComplete="off" />
                  {pRow === i && !!products.data?.length && <ul className="card absolute z-10 mt-1 max-h-56 w-full overflow-y-auto p-1 shadow-pop">{products.data.flatMap((p) => p.variants.map((v) => <li key={v.id}><button type="button" className="flex w-full justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-ink-50 dark:hover:bg-ink-800" onClick={() => { setValue(`items.${i}.productName`, `${p.title}${v.title !== 'Default' ? ` – ${v.title}` : ''}`); setValue(`items.${i}.productId`, p.id); setValue(`items.${i}.variantId`, v.id); setValue(`items.${i}.sku`, v.sku ?? ''); setValue(`items.${i}.unitPrice`, Number(v.price) as any); setPRow(null); }}><span>{p.title} <span className="text-ink-500">· {v.title}</span></span><span className="text-ink-500">{v.sku} · {money(v.price)}</span></button></li>))}</ul>}
                  <Err m={errors.items?.[i]?.productName?.message} /></div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5"><Field label="SKU"><Input {...register(`items.${i}.sku`)} /></Field><Field label="Qty" error={errors.items?.[i]?.quantity?.message}><Input type="number" min={1} step={1} {...register(`items.${i}.quantity`)} /></Field><Field label="Unit price" error={errors.items?.[i]?.unitPrice?.message}><Input type="number" min={0} step="0.01" {...register(`items.${i}.unitPrice`)} /></Field><Field label="Line discount"><Input type="number" min={0} step="0.01" {...register(`items.${i}.discount`)} /></Field>
                  <div className="flex items-end justify-between gap-2"><span className="pb-2 text-sm font-bold">{money(Math.max(0, (Number(w.items?.[i]?.quantity) || 0) * (Number(w.items?.[i]?.unitPrice) || 0) - (Number(w.items?.[i]?.discount) || 0)))}</span>{fields.length > 1 && <Button type="button" variant="ghost" className="!p-2 text-red-600" aria-label="Remove item" onClick={() => remove(i)}><Trash2 className="h-4 w-4" /></Button>}</div></div>
              </div>))}</div>
            <Err m={(errors.items as any)?.message ?? (errors.items as any)?.root?.message} />
          </Card>}
          <Card title="Addresses"><div className="grid gap-5 p-4 md:grid-cols-2"><div><p className="mb-2 text-sm font-semibold">Shipping</p>{A('shippingAddress')}</div><div><label className="mb-2 flex items-center gap-2 text-sm font-semibold">Billing {!edit && <span className="ml-2 flex items-center gap-1 text-xs font-normal"><input type="checkbox" {...register('sameBilling')} />same as shipping</span>}</label>{(edit || !w.sameBilling) ? A('billingAddress') : <p className="text-sm text-ink-400">Uses the shipping address.</p>}</div></div></Card>
        </div>
        <div className="space-y-4">
          <Card title="Order summary"><div className="space-y-3 p-4">
            {!edit && <div className="grid grid-cols-3 gap-2"><Field label="Discount"><Input type="number" min={0} step="0.01" {...register('discount')} /></Field><Field label="Tax"><Input type="number" min={0} step="0.01" {...register('tax')} /></Field><Field label="Shipping"><Input type="number" min={0} step="0.01" {...register('shipping')} /></Field></div>}
            <dl className="space-y-1.5 text-sm"><div className="flex justify-between"><dt className="text-ink-500">Subtotal</dt><dd>{money(totals.sub)}</dd></div><div className="flex justify-between"><dt className="text-ink-500">Discount</dt><dd>− {money(w.discount as any)}</dd></div><div className="flex justify-between"><dt className="text-ink-500">Tax</dt><dd>{money(w.tax as any)}</dd></div><div className="flex justify-between"><dt className="text-ink-500">Shipping</dt><dd>{money(w.shipping as any)}</dd></div><div className="flex justify-between border-t border-ink-100 pt-2 text-base font-extrabold dark:border-ink-800"><dt>Grand total</dt><dd>{money(totals.total)}</dd></div></dl>
            <p className="text-xs text-ink-400">The server recalculates totals; this is a preview.</p></div></Card>
          <Card title="Details"><div className="space-y-3 p-4">
            <Field label="Payment status"><Select {...register('paymentStatus')}>{['PENDING', 'PAID'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>
            {!edit && <Field label="Currency"><Select {...register('currency')}>{['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((c) => <option key={c}>{c}</option>)}</Select></Field>}
            <Field label="Tags" hint="Comma separated"><Input {...register('tags')} /></Field>
            <Field label="Order notes"><textarea className="input min-h-[80px]" maxLength={2000} {...register('notes')} /></Field>
            <p className="text-xs text-ink-500">Source: <b>{live && w.pushToShopify ? 'CRM → Shopify' : 'CRM'}</b></p></div></Card>
        </div>
      </div>
    </form>
  );
}
