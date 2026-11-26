import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Download, Plus, Search, Trash2, Upload } from 'lucide-react';
import { customerService } from '../services/crmService';
import { orderService } from '../services/orderService';
import { errMsg } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Skeleton } from '../components/ui';
import { Customer } from '../types';
import { Badge } from '../components/ui';
import { date, money } from '../utils/format';

const schema = z.object({ name: z.string().trim().min(1, 'Name is required'), email: z.string().email('Invalid email').or(z.literal('')), phone: z.string().max(30).optional() });
type F = z.infer<typeof schema>;

export default function Customers() {
  const { can } = useAuth(); const qc = useQueryClient(); const [sp] = useSearchParams(); const file = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState(sp.get('q') ?? ''); const dq = useDebounce(search);
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState('createdAt'); const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [view, setView] = useState<'active' | 'trash'>('active');
  const [sel, setSel] = useState<Set<string>>(new Set()); const [confirm, setConfirm] = useState(false);
  const [edit, setEdit] = useState<Customer | 'new' | null>(null); const [detail, setDetail] = useState<Customer | null>(null);
  const params = { q: dq || undefined, page, pageSize, sortBy: sort, sortDir: dir, view };
  const list = useQuery({ queryKey: ['customers', params], queryFn: () => customerService.list(params), placeholderData: (p) => p });
  const rows = list.data?.data ?? [];
  const inv = () => { qc.invalidateQueries({ queryKey: ['customers'] }); setSel(new Set()); };
  const { register, handleSubmit, reset, formState: { errors } } = useForm<F>({ resolver: zodResolver(schema) });
  const open = (c: Customer | 'new') => { reset(c === 'new' ? { name: '', email: '', phone: '' } : { name: c.name, email: c.email ?? '', phone: c.phone ?? '' }); setEdit(c); };
  const save = useMutation({ mutationFn: (v: F) => (edit === 'new' ? customerService.create({ ...v, email: v.email || undefined }) : customerService.update((edit as Customer).id, { ...v, email: v.email || undefined })), onSuccess: () => { toast.success('Customer saved'); setEdit(null); inv(); }, onError: (e) => toast.error(errMsg(e)) });
  const bulk = useMutation({ mutationFn: (restore: boolean) => (restore ? customerService.bulkRestore([...sel]) : customerService.bulkDelete([...sel])), onSuccess: (r) => { toast.success(`${r.affected} customer(s) updated`); setConfirm(false); inv(); }, onError: (e) => toast.error(errMsg(e)) });
  const imp = useMutation({ mutationFn: (f: File) => customerService.importCsv(f), onSuccess: (r) => { toast.success(`${r.created} created, ${r.duplicatesSkipped} duplicates skipped, ${r.failed} failed`); inv(); }, onError: (e) => toast.error(errMsg(e)) });
  const history = useQuery({ queryKey: ['cust-orders', detail?.id], queryFn: () => orderService.list({ customerId: detail!.id, page: 1, pageSize: 20, sortBy: 'orderDate', sortDir: 'desc', view: 'active' } as any), enabled: !!detail });
  const sortBy = (k: string) => { setDir(sort === k && dir === 'asc' ? 'desc' : 'asc'); setSort(k); setPage(1); };

  return (
    <>
      <PageHeader title="Customers" subtitle="Lifetime orders and spend per customer" actions={<>
        {can('MANAGER') && <><input ref={file} hidden type="file" accept=".csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) imp.mutate(f); e.target.value = ''; }} /><Button variant="secondary" onClick={() => file.current?.click()} loading={imp.isPending}><Upload className="h-4 w-4" />Import CSV</Button><Button variant="secondary" onClick={() => customerService.export(dq || undefined)}><Download className="h-4 w-4" />Export</Button></>}
        <Button onClick={() => open('new')}><Plus className="h-4 w-4" />Add customer</Button></>} />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3 dark:border-ink-800">
          <div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-400" /><Input className="!pl-9" placeholder="Search name, email or phone" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search customers" /></div>
          {can('MANAGER') && <div className="inline-flex rounded-lg border border-ink-200 p-0.5 text-xs font-semibold dark:border-ink-700">{(['active', 'trash'] as const).map((v) => <button key={v} onClick={() => { setView(v); setPage(1); setSel(new Set()); }} className={`rounded-md px-3 py-1.5 ${view === v ? 'bg-brand-700 text-white' : 'text-ink-600'}`}>{v === 'active' ? 'Active' : 'Archived'}</button>)}</div>}
          {sel.size > 0 && can('MANAGER') && (view === 'active' ? <Button variant="danger" onClick={() => setConfirm(true)}><Trash2 className="h-4 w-4" />Archive {sel.size}</Button> : <Button variant="secondary" onClick={() => bulk.mutate(true)}>Restore {sel.size}</Button>)}
        </div>
        {list.isError ? <ErrorState message={errMsg(list.error)} onRetry={() => list.refetch()} /> : <div className="overflow-x-auto"><table className="w-full min-w-[760px]">
          <thead className="border-b border-ink-100 bg-ink-50/70 dark:border-ink-800 dark:bg-ink-800/40"><tr><th className="w-10 px-3"><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
            <th className="th"><button onClick={() => sortBy('name')}>Name {sort === 'name' ? (dir === 'asc' ? '↑' : '↓') : ''}</button></th><th className="th"><button onClick={() => sortBy('email')}>Email {sort === 'email' ? (dir === 'asc' ? '↑' : '↓') : ''}</button></th><th className="th">Phone</th><th className="th text-right">Orders</th><th className="th text-right">Total spent</th><th className="th">Last order</th><th className="th"><button onClick={() => sortBy('createdAt')}>Created {sort === 'createdAt' ? (dir === 'asc' ? '↑' : '↓') : ''}</button></th></tr></thead>
          <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={8} className="p-3"><Skeleton className="h-6" /></td></tr>)}
            {rows.map((c) => <tr key={c.id} className="hover:bg-ink-50 dark:hover:bg-ink-800/50"><td className="px-3"><input type="checkbox" aria-label={`Select ${c.name}`} checked={sel.has(c.id)} onChange={() => { const n = new Set(sel); n.has(c.id) ? n.delete(c.id) : n.add(c.id); setSel(n); }} /></td>
              <td className="td font-semibold"><button className="text-brand-700 hover:underline dark:text-brand-300" onClick={() => setDetail(c)}>{c.name}</button></td><td className="td text-ink-500">{c.email ?? '—'}</td><td className="td text-ink-500">{c.phone ?? '—'}</td><td className="td text-right">{c.totalOrders}</td><td className="td text-right font-semibold">{money(c.totalSpent)}</td><td className="td text-ink-500">{date(c.lastOrderAt)}</td><td className="td text-ink-500">{date(c.createdAt)}</td></tr>)}
          </tbody></table>
          {!list.isLoading && !rows.length && <EmptyState title={dq ? 'No customers match your search' : 'No customers yet'} hint="Customers are created with orders, imports and Shopify sync — or add one manually." />}</div>}
        {list.data && <Pagination {...list.data.meta} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />}
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'Add customer' : 'Edit customer'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} onClick={handleSubmit((v) => save.mutate(v))}>Save</Button></>}>
        <div className="space-y-3"><Field label="Name" error={errors.name?.message}><Input {...register('name')} /></Field><Field label="Email" error={errors.email?.message}><Input type="email" {...register('email')} /></Field><Field label="Phone" error={errors.phone?.message}><Input {...register('phone')} /></Field></div></Modal>
      <Modal open={!!detail} onClose={() => setDetail(null)} wide title={detail?.name ?? ''} footer={<Button variant="secondary" onClick={() => { const c = detail!; setDetail(null); open(c); }}>Edit customer</Button>}>
        {detail && <><div className="mb-4 grid grid-cols-3 gap-3 text-sm"><div><p className="text-xs text-ink-500">Email</p><p className="font-semibold">{detail.email ?? '—'}</p></div><div><p className="text-xs text-ink-500">Orders</p><p className="font-semibold">{detail.totalOrders}</p></div><div><p className="text-xs text-ink-500">Total spent</p><p className="font-semibold">{money(detail.totalSpent)}</p></div></div>
          <h3 className="mb-2 text-sm font-bold">Order history</h3>{history.isLoading ? <Skeleton className="h-20" /> : !history.data?.data.length ? <p className="text-sm text-ink-500">No orders yet.</p> : <table className="w-full text-sm"><tbody className="divide-y divide-ink-100 dark:divide-ink-800">{history.data.data.map((o) => <tr key={o.id}><td className="py-2 font-semibold"><a className="text-brand-700 hover:underline" href={`/orders/${o.id}`}>{o.orderNumber}</a></td><td className="text-ink-500">{date(o.orderDate)}</td><td><Badge value={o.fulfillmentStatus} /></td><td className="text-right font-semibold">{money(o.total, o.currency)}</td></tr>)}</tbody></table>}</>}
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} danger title={`Archive ${sel.size} customer(s)?`} confirmLabel="Archive" loading={bulk.isPending} onConfirm={() => bulk.mutate(false)}><p>Archived customers are hidden but keep their order history. You can restore them from the Archived tab.</p></ConfirmDialog>
    </>
  );
}
