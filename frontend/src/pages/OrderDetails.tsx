import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Download, Pencil, Printer, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { orderService } from '../services/orderService';
import { aiService } from '../services/crmService';
import { errMsg } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Badge, Button, Card, ConfirmDialog, ErrorState, Field, Input, PageHeader, ScopeTag, Select, Skeleton } from '../components/ui';
import { Address, OrderDetail } from '../types';
import { dateTime, date, human, money } from '../utils/format';

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-4 py-1.5 text-sm"><dt className="text-ink-500">{k}</dt><dd className="text-right font-semibold">{v ?? '—'}</dd></div>;
const Addr = ({ a }: { a: Address | null }) => a ? <address className="text-sm not-italic leading-relaxed text-ink-700 dark:text-ink-200">{[a.name, a.line1, a.line2, [a.city, a.province, a.zip].filter(Boolean).join(', '), a.country, a.phone].filter(Boolean).map((l, i) => <div key={i}>{l}</div>)}</address> : <p className="text-sm text-ink-400">Not provided</p>;

export default function OrderDetails() {
  const { id = '' } = useParams(); const nav = useNavigate(); const qc = useQueryClient(); const { can } = useAuth();
  const q = useQuery({ queryKey: ['order', id], queryFn: () => orderService.get(id) });
  const [dlg, setDlg] = useState<null | 'delete' | 'cancel'>(null); const [note, setNote] = useState('');
  const refresh = (o: OrderDetail) => { qc.setQueryData(['order', id], o); qc.invalidateQueries({ queryKey: ['orders'] }); };
  const upd = useMutation({ mutationFn: (b: object) => orderService.update(id, b), onSuccess: (o) => { refresh(o); toast.success('Order updated (CRM only)'); }, onError: (e) => toast.error(errMsg(e)) });
  const sync = useMutation({ mutationFn: () => orderService.syncOne(id), onSuccess: (o) => { refresh(o); toast.success('Synced from Shopify'); }, onError: (e) => toast.error(errMsg(e)) });
  const cancel = useMutation({ mutationFn: () => orderService.shopifyCancel(id), onSuccess: (o) => { refresh(o); setDlg(null); toast.success('Order cancelled in Shopify'); }, onError: (e) => toast.error(errMsg(e)) });
  const del = useMutation({ mutationFn: () => orderService.remove(id), onSuccess: () => { toast.success('Moved to trash (Shopify untouched)'); qc.invalidateQueries({ queryKey: ['orders'] }); nav('/orders'); }, onError: (e) => toast.error(errMsg(e)) });
  const addNote = useMutation({ mutationFn: () => orderService.addNote(id, note), onSuccess: () => { setNote(''); qc.invalidateQueries({ queryKey: ['order', id] }); }, onError: (e) => toast.error(errMsg(e)) });
  const ai = useMutation({ mutationFn: () => aiService.summary(id), onError: (e) => toast.error(errMsg(e)) });

  if (q.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;
  if (q.isError || !q.data) return <Card><ErrorState message={errMsg(q.error)} onRetry={() => q.refetch()} /></Card>;
  const o = q.data; const shopify = !!o.shopifyOrderId; const trashed = !!o.deletedAt;

  return (
    <>
      <PageHeader title={`Order ${o.orderNumber}`} subtitle={`Placed ${dateTime(o.orderDate)}${trashed ? ' · In trash' : ''}`} actions={<span className="no-print flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" />Print</Button>
        <Button variant="secondary" onClick={() => orderService.exportSelection({ ids: [id] })}><Download className="h-4 w-4" />Export</Button>
        {shopify && can('MANAGER') && <Button variant="secondary" loading={sync.isPending} onClick={() => sync.mutate()}><RefreshCw className="h-4 w-4" />Sync from Shopify</Button>}
        {!trashed && <Link to={`/orders/${id}/edit`} className="btn-secondary"><Pencil className="h-4 w-4" />Edit</Link>}
        {!trashed && can('MANAGER') && <Button variant="danger" onClick={() => setDlg('delete')}><Trash2 className="h-4 w-4" />Delete</Button>}</span>} />
      <div className="mb-4 flex flex-wrap items-center gap-2"><Badge value={o.status} /><Badge value={o.paymentStatus} /><Badge value={o.fulfillmentStatus} /><Badge value={o.source} />{o.tags.map((t) => <span key={t} className="rounded bg-ink-100 px-1.5 py-0.5 text-xs font-semibold dark:bg-ink-800">{t}</span>)}</div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Line items"><div className="overflow-x-auto"><table className="w-full min-w-[560px]"><thead><tr className="border-b border-ink-100 dark:border-ink-800"><th className="th">Product</th><th className="th">SKU</th><th className="th text-right">Qty</th><th className="th text-right">Unit price</th><th className="th text-right">Discount</th><th className="th text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-ink-100 dark:divide-ink-800">{o.items.map((i) => <tr key={i.id}><td className="td"><b>{i.productName}</b>{i.variantTitle && <span className="block text-xs text-ink-500">{i.variantTitle}</span>}{i.shopifyProductId && <span className="block text-[11px] text-ink-400">Product {i.shopifyProductId} · Variant {i.shopifyVariantId}</span>}</td><td className="td text-ink-500">{i.sku ?? '—'}</td><td className="td text-right">{i.quantity}</td><td className="td text-right">{money(i.unitPrice, o.currency)}</td><td className="td text-right">{money(i.discount, o.currency)}</td><td className="td text-right font-semibold">{money(i.total, o.currency)}</td></tr>)}</tbody></table></div>
            <dl className="ml-auto max-w-xs border-t border-ink-100 px-4 py-3 dark:border-ink-800"><Row k="Subtotal" v={money(o.subtotal, o.currency)} /><Row k="Discount" v={`− ${money(o.discount, o.currency)}`} /><Row k="Tax" v={money(o.tax, o.currency)} /><Row k="Shipping" v={money(o.shipping, o.currency)} /><div className="mt-1 border-t border-ink-100 pt-1 dark:border-ink-800"><Row k="Total" v={<span className="text-base">{money(o.total, o.currency)}</span>} /></div></dl></Card>
          <Card title="AI summary" action={<Button variant="secondary" className="!py-1" loading={ai.isPending} onClick={() => ai.mutate()}><Sparkles className="h-4 w-4" />{ai.data ? 'Regenerate' : 'Summarise'}</Button>}>
            <div className="p-4 text-sm">{!ai.data ? <p className="text-ink-500">Get a short summary, attention flags and a customer-friendly status message. Personal details (name, email, phone, address) are never sent to the AI.</p> : <div className="space-y-3"><p>{ai.data.summary}</p>{ai.data.flags.length > 0 && <ul className="list-disc space-y-1 pl-5 text-amber-800 dark:text-amber-300">{ai.data.flags.map((f) => <li key={f}>{f}</li>)}</ul>}{ai.data.customerMessage && <div className="rounded-lg bg-ink-50 p-3 dark:bg-ink-800"><p className="mb-1 text-xs font-semibold text-ink-500">Customer-friendly message</p>{ai.data.customerMessage}</div>}{!ai.data.ai && <p className="text-xs text-ink-400">AI unavailable — showing a rule-based summary.</p>}</div>}</div></Card>
          <Card title="Notes & internal remarks"><div className="space-y-3 p-4">
            <div className="flex gap-2"><Input placeholder="Add an internal remark…" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} onKeyDown={(e) => e.key === 'Enter' && note.trim() && addNote.mutate()} /><Button onClick={() => addNote.mutate()} disabled={!note.trim()} loading={addNote.isPending}>Add</Button></div>
            {o.notes && <p className="rounded-lg bg-amber-50 p-3 text-sm dark:bg-amber-900/20"><b>Order note:</b> {o.notes}</p>}
            {o.orderNotes.map((n) => <div key={n.id} className="border-l-2 border-brand-300 pl-3 text-sm"><p>{n.body}</p><p className="text-xs text-ink-500">{n.author?.name ?? 'System'} · {dateTime(n.createdAt)}</p></div>)}</div></Card>
          <Card title="Activity timeline"><ul className="divide-y divide-ink-100 dark:divide-ink-800">{o.activity.length === 0 && <li className="p-4 text-sm text-ink-500">No activity recorded.</li>}{o.activity.map((a) => <li key={a.id} className="flex justify-between gap-3 px-4 py-2.5 text-sm"><span>{a.message}</span><span className="shrink-0 text-xs text-ink-500">{a.user?.name ?? 'System'} · {dateTime(a.createdAt)}</span></li>)}</ul></Card>
          {shopify && <Card title="Webhook synchronization history"><ul className="divide-y divide-ink-100 dark:divide-ink-800">{o.webhooks.length === 0 && <li className="p-4 text-sm text-ink-500">No webhook events received for this order yet.</li>}{o.webhooks.map((w) => <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"><span className="font-semibold">{w.topic}</span><Badge value={w.status} /><span className="text-xs text-ink-500">{dateTime(w.receivedAt)}{w.error ? ` · ${w.error}` : ''}</span></li>)}</ul></Card>}
        </div>
        <div className="space-y-4">
          <Card title="Order information"><dl className="px-4 py-2"><Row k="Order number" v={o.orderNumber} /><Row k="Shopify order ID" v={o.shopifyOrderId} /><Row k="Order date" v={date(o.orderDate)} /><Row k="Currency" v={o.currency} /><Row k="Source" v={human(o.source)} /><Row k="Store" v={o.store?.shopDomain} /><Row k="Last Shopify update" v={dateTime(o.shopifyUpdatedAt)} /></dl></Card>
          <Card title="Customer"><dl className="px-4 py-2"><Row k="Name" v={o.customerId ? <Link className="text-brand-700 hover:underline dark:text-brand-300" to={`/customers?q=${encodeURIComponent(o.customerEmail ?? o.customerName)}`}>{o.customerName}</Link> : o.customerName} /><Row k="Email" v={o.customerEmail} /><Row k="Phone" v={o.customerPhone} /><Row k="Customer ID" v={<span className="text-xs">{o.customerId}</span>} /></dl>
            <div className="grid gap-4 border-t border-ink-100 p-4 dark:border-ink-800"><div><p className="mb-1 text-xs font-semibold text-ink-500">Shipping address</p><Addr a={o.shippingAddress} /></div><div><p className="mb-1 text-xs font-semibold text-ink-500">Billing address</p><Addr a={o.billingAddress} /></div></div></Card>
          {!trashed && <Card title="Update status" action={<ScopeTag />}><div className="space-y-3 p-4">
            <Field label="Fulfillment"><Select value={o.fulfillmentStatus} onChange={(e) => upd.mutate({ fulfillmentStatus: e.target.value })} disabled={upd.isPending}>{['UNFULFILLED', 'PARTIAL', 'FULFILLED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>
            {can('MANAGER') && <><Field label="Payment"><Select value={o.paymentStatus} onChange={(e) => upd.mutate({ paymentStatus: e.target.value })} disabled={upd.isPending}>{['PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUNDED', 'VOIDED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>
              <Field label="Order status"><Select value={o.status} onChange={(e) => upd.mutate({ status: e.target.value })} disabled={upd.isPending}>{['OPEN', 'CLOSED', 'CANCELLED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field></>}
            <p className="text-xs text-ink-500">Status edits here change only the CRM record.</p></div></Card>}
          {shopify && can('MANAGER') && o.status !== 'CANCELLED' && !trashed && <Card title="Shopify actions" action={<ScopeTag shopify />}><div className="p-4"><Button variant="danger" className="w-full" onClick={() => setDlg('cancel')}>Cancel order in Shopify</Button><p className="mt-2 text-xs text-ink-500">Cancels the real order in your Shopify store. Separate from deleting it from the CRM.</p></div></Card>}
        </div>
      </div>
      <ConfirmDialog open={dlg === 'delete'} onClose={() => setDlg(null)} danger title="Move order to trash?" confirmLabel="Move to trash" loading={del.isPending} onConfirm={() => del.mutate()}><p>Order {o.orderNumber} will be hidden from the CRM and can be restored from Trash. <b>It is not deleted or cancelled in Shopify.</b></p></ConfirmDialog>
      <ConfirmDialog open={dlg === 'cancel'} onClose={() => setDlg(null)} danger title="Cancel this order in Shopify?" confirmLabel="Cancel in Shopify" loading={cancel.isPending} requireText={o.orderNumber} onConfirm={() => cancel.mutate()}><p><b>This affects your live Shopify store.</b> The order will be cancelled there and the CRM copy refreshed. This cannot be undone from the CRM.</p></ConfirmDialog>
    </>
  );
}
