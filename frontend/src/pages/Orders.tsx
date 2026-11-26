import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Archive, ArrowDown, ArrowUp, Columns3, Download, FileUp, Plus, RefreshCw, RotateCcw, Search, Tag, Trash2, X } from 'lucide-react';
import { orderService, Selection } from '../services/orderService';
import { shopifyService } from '../services/crmService';
import { errMsg } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Skeleton } from '../components/ui';
import { OrderFilters, OrderQuery, OrderRow } from '../types';
import { cx, date, human, money } from '../utils/format';

const COLS = [['email', 'Email'], ['date', 'Order date'], ['products', 'Products'], ['total', 'Total'], ['currency', 'Currency'], ['payment', 'Payment'], ['fulfillment', 'Fulfillment'], ['source', 'Source']] as const;
const SORTABLE: Record<string, string> = { number: 'orderNumber', customer: 'customerName', date: 'orderDate', total: 'total' };

export default function Orders() {
  const { can } = useAuth(); const qc = useQueryClient(); const [sp, setSp] = useSearchParams();
  const view = (sp.get('view') ?? 'active') as 'active' | 'archived' | 'trash';
  const [search, setSearch] = useState(sp.get('q') ?? ''); const dq = useDebounce(search);
  const [f, setF] = useState<Partial<OrderFilters>>({});
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState<{ by: string; dir: 'asc' | 'desc' }>({ by: 'orderDate', dir: 'desc' });
  const [hidden, setHidden] = useState<string[]>(['currency']); const [colMenu, setColMenu] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set()); const [allFiltered, setAllFiltered] = useState(false);
  const [dialog, setDialog] = useState<null | 'delete' | 'purge' | 'tags' | 'status'>(null);
  const [reason, setReason] = useState(''); const [tagAdd, setTagAdd] = useState(''); const [tagRemove, setTagRemove] = useState(''); const [bulkStatus, setBulkStatus] = useState({ status: '', paymentStatus: '', fulfillmentStatus: '' });

  const filters: OrderFilters = { ...f, q: dq || undefined, view };
  const query: OrderQuery = { ...filters, page, pageSize, sortBy: sort.by, sortDir: sort.dir };
  const list = useQuery({ queryKey: ['orders', query], queryFn: () => orderService.list(query), placeholderData: (p) => p });
  const rows = list.data?.data ?? []; const meta = list.data?.meta;
  const reset = () => { setPage(1); setSelected(new Set()); setAllFiltered(false); };
  const setFilter = (k: keyof OrderFilters, v: string) => { setF((x) => ({ ...x, [k]: v || undefined })); reset(); };
  const sel: Selection = allFiltered ? { filter: filters } : { ids: [...selected] };
  const count = allFiltered ? meta?.total ?? 0 : selected.size;
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const show = (k: string) => !hidden.includes(k);

  const done = (label: string) => (r: { affected: number; skipped: number; failed: number }) => {
    toast.success(`${label}: ${r.affected} updated${r.skipped ? `, ${r.skipped} skipped` : ''}${r.failed ? `, ${r.failed} failed` : ''}`);
    setDialog(null); reset(); qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['d-stats'] });
  };
  const bulk = useMutation({
    mutationFn: (a: { action: any; extra?: object }) => orderService.bulk(a.action, sel, a.extra),
    onSuccess: (r, a) => done(({ delete: 'Moved to trash', archive: 'Archived', restore: 'Restored', purge: 'Permanently deleted', status: 'Status updated', tags: 'Tags updated' } as any)[a.action])(r),
    onError: (e) => toast.error(errMsg(e)),
  });
  const exp = useMutation({ mutationFn: () => (selected.size && !allFiltered ? orderService.exportSelection(sel) : orderService.exportFiltered(filters)), onError: (e) => toast.error(errMsg(e)) });
  const sync = useMutation({ mutationFn: () => shopifyService.sync('latest'), onSuccess: () => { toast.success('Shopify sync started'); setTimeout(() => qc.invalidateQueries({ queryKey: ['orders'] }), 4000); }, onError: (e) => toast.error(errMsg(e)) });

  const th = (label: string, key?: string, cls = '') => {
    const col = key && SORTABLE[key]; const active = col && sort.by === col;
    return <th className={cx('th', cls)} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>{col ? <button className="inline-flex items-center gap-1 hover:text-ink-900 dark:hover:text-white" onClick={() => { setSort(active ? { by: col, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { by: col, dir: 'asc' }); setPage(1); }}>{label}{active && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}</button> : label}</th>;
  };
  const activeFilters = useMemo(() => Object.values(f).filter(Boolean).length, [f]);
  const tabs = [['active', 'Active'], ['archived', 'Archived'], ['trash', 'Trash']] as const;

  return (
    <>
      <PageHeader title="Orders" subtitle="Server-side search, filters and pagination" actions={<>
        <Button variant="secondary" onClick={() => list.refetch()} aria-label="Refresh"><RefreshCw className={cx('h-4 w-4', list.isFetching && 'animate-spin')} />Refresh</Button>
        {can('MANAGER') && <Button variant="secondary" onClick={() => sync.mutate()} loading={sync.isPending}>Sync Shopify</Button>}
        {can('MANAGER') && <Link to="/import" className="btn-secondary"><FileUp className="h-4 w-4" />Bulk import</Link>}
        <Link to="/orders/new" className="btn-primary"><Plus className="h-4 w-4" />New order</Link></>} />
      <div className="mb-3 flex gap-1 border-b border-ink-200 dark:border-ink-800">{tabs.map(([v, l]) => <button key={v} onClick={() => { setSp(v === 'active' ? {} : { view: v }); reset(); }} className={cx('-mb-px border-b-2 px-3.5 py-2 text-sm font-semibold', view === v ? 'border-brand-700 text-brand-800 dark:text-brand-200' : 'border-transparent text-ink-500 hover:text-ink-800')}>{l}</button>)}</div>
      <Card>
        <div className="space-y-3 border-b border-ink-100 p-3 dark:border-ink-800">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-400" /><Input className="!pl-9" placeholder="Order #, customer, email, Shopify ID, product…" value={search} onChange={(e) => { setSearch(e.target.value); reset(); }} aria-label="Search orders" /></div>
            <Select aria-label="Order status" className="!w-auto" value={f.status ?? ''} onChange={(e) => setFilter('status', e.target.value)}><option value="">Any status</option>{['OPEN', 'CLOSED', 'CANCELLED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select>
            <Select aria-label="Payment status" className="!w-auto" value={f.paymentStatus ?? ''} onChange={(e) => setFilter('paymentStatus', e.target.value)}><option value="">Any payment</option>{['PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUNDED', 'VOIDED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select>
            <Select aria-label="Fulfillment status" className="!w-auto" value={f.fulfillmentStatus ?? ''} onChange={(e) => setFilter('fulfillmentStatus', e.target.value)}><option value="">Any fulfillment</option>{['UNFULFILLED', 'PARTIAL', 'FULFILLED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select>
            <Select aria-label="Source" className="!w-auto" value={f.source ?? ''} onChange={(e) => setFilter('source', e.target.value)}><option value="">Any source</option><option value="SHOPIFY">Shopify</option><option value="CRM">CRM</option><option value="IMPORT">Import</option></Select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="From date" className="!w-auto" value={f.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} /><span className="text-xs text-ink-400">to</span><Input type="date" aria-label="To date" className="!w-auto" value={f.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
            {activeFilters > 0 && <Button variant="ghost" onClick={() => { setF({}); reset(); }}><X className="h-4 w-4" />Clear filters</Button>}
            <div className="ml-auto flex gap-2">
              <div className="relative"><Button variant="secondary" onClick={() => setColMenu(!colMenu)}><Columns3 className="h-4 w-4" />Columns</Button>
                {colMenu && <div className="card absolute right-0 z-10 mt-1 w-44 p-2 shadow-pop">{COLS.map(([k, l]) => <label key={k} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-ink-50 dark:hover:bg-ink-800"><input type="checkbox" checked={show(k)} onChange={() => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]))} />{l}</label>)}</div>}</div>
              <Button variant="secondary" onClick={() => exp.mutate()} loading={exp.isPending}><Download className="h-4 w-4" />Export {selected.size && !allFiltered ? 'selected' : 'filtered'}</Button>
            </div>
          </div>
        </div>
        {count > 0 && can('MANAGER') && (
          <div className="flex flex-wrap items-center gap-2 bg-brand-50 px-4 py-2.5 text-sm dark:bg-brand-900/40">
            <b>{count.toLocaleString('en-IN')} selected</b>
            {!allFiltered && allOnPage && meta && meta.total > rows.length && <button className="font-semibold text-brand-700 underline dark:text-brand-300" onClick={() => setAllFiltered(true)}>Select all {meta.total.toLocaleString('en-IN')} matching orders</button>}
            {allFiltered && <button className="font-semibold text-brand-700 underline dark:text-brand-300" onClick={reset}>Clear selection</button>}
            <div className="ml-auto flex flex-wrap gap-2">
              {view === 'active' && <Button variant="secondary" onClick={() => bulk.mutate({ action: 'archive' })}><Archive className="h-4 w-4" />Archive</Button>}
              {view !== 'active' && <Button variant="secondary" onClick={() => bulk.mutate({ action: 'restore' })}><RotateCcw className="h-4 w-4" />Restore</Button>}
              {view === 'active' && <><Button variant="secondary" onClick={() => setDialog('tags')}><Tag className="h-4 w-4" />Tags</Button><Button variant="secondary" onClick={() => setDialog('status')}>Update status</Button></>}
              {view !== 'trash' ? <Button variant="danger" onClick={() => setDialog('delete')}><Trash2 className="h-4 w-4" />Delete</Button> : can() && <Button variant="danger" onClick={() => setDialog('purge')}><Trash2 className="h-4 w-4" />Delete permanently</Button>}
            </div>
          </div>)}
        {list.isError ? <ErrorState message={errMsg(list.error)} onRetry={() => list.refetch()} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead className="border-b border-ink-100 bg-ink-50/70 dark:border-ink-800 dark:bg-ink-800/40"><tr>
                <th className="w-10 px-3"><input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={() => { const n = new Set(selected); if (allOnPage) rows.forEach((r) => n.delete(r.id)); else rows.forEach((r) => n.add(r.id)); setSelected(n); setAllFiltered(false); }} /></th>
                {th('Order', 'number')}{th('Customer', 'customer')}{show('email') && th('Email')}{show('date') && th('Date', 'date')}{show('products') && th('Products')}{show('total') && th('Total', 'total', 'text-right')}{show('currency') && th('Currency')}{show('payment') && th('Payment')}{show('fulfillment') && th('Fulfillment')}{show('source') && th('Source')}<th className="th" />
              </tr></thead>
              <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
                {list.isLoading && Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={12} className="px-3 py-2.5"><Skeleton className="h-6" /></td></tr>)}
                {rows.map((o: OrderRow) => (
                  <tr key={o.id} className={cx('hover:bg-ink-50 dark:hover:bg-ink-800/50', selected.has(o.id) && 'bg-brand-50/60 dark:bg-brand-900/20')}>
                    <td className="px-3"><input type="checkbox" aria-label={`Select ${o.orderNumber}`} checked={allFiltered || selected.has(o.id)} onChange={() => { setAllFiltered(false); const n = new Set(selected); n.has(o.id) ? n.delete(o.id) : n.add(o.id); setSelected(n); }} /></td>
                    <td className="td font-bold"><Link to={`/orders/${o.id}`} className="text-brand-700 hover:underline dark:text-brand-300">{o.orderNumber}</Link>{o.status === 'CANCELLED' && <span className="ml-2"><Badge value="CANCELLED" /></span>}</td>
                    <td className="td">{o.customerName}</td>
                    {show('email') && <td className="td text-ink-500">{o.customerEmail ?? '—'}</td>}
                    {show('date') && <td className="td whitespace-nowrap text-ink-500">{date(o.orderDate)}</td>}
                    {show('products') && <td className="td max-w-[220px] truncate text-ink-600 dark:text-ink-300" title={o.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')}>{o.items[0]?.productName ?? '—'}{o.items.length > 1 && <span className="text-ink-400"> +{o.items.length - 1}</span>}</td>}
                    {show('total') && <td className="td text-right font-semibold tabular-nums">{money(o.total, o.currency)}</td>}
                    {show('currency') && <td className="td text-ink-500">{o.currency}</td>}
                    {show('payment') && <td className="td"><Badge value={o.paymentStatus} /></td>}
                    {show('fulfillment') && <td className="td"><Badge value={o.fulfillmentStatus} /></td>}
                    {show('source') && <td className="td"><Badge value={o.source} /></td>}
                    <td className="td text-right"><Link className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300" to={`/orders/${o.id}`}>View</Link></td>
                  </tr>))}
              </tbody>
            </table>
            {!list.isLoading && rows.length === 0 && <EmptyState title={activeFilters || dq ? 'No orders match these filters' : view === 'trash' ? 'Trash is empty' : 'No orders yet'} hint={activeFilters || dq ? 'Try removing a filter or searching for something else.' : 'Create an order, import a CSV/XLSX file, or connect Shopify.'} action={!activeFilters && !dq && view === 'active' ? <Link to="/orders/new" className="btn-primary">Create order</Link> : undefined} />}
          </div>)}
        {meta && <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} pageSize={pageSize} onPage={(p) => { setPage(p); }} onPageSize={(n) => { setPageSize(n); setPage(1); }} />}
      </Card>

      <ConfirmDialog open={dialog === 'delete'} onClose={() => setDialog(null)} danger title={`Move ${count.toLocaleString('en-IN')} order(s) to trash?`} confirmLabel="Move to trash" loading={bulk.isPending} requireText={count > 10 ? 'DELETE' : undefined} onConfirm={() => bulk.mutate({ action: 'delete', extra: { reason: reason || undefined } })}>
        <p>These orders are hidden from the CRM and can be restored from the Trash tab. <b>Nothing is deleted from Shopify.</b></p>
        {!allFiltered && selected.size <= 5 && <p className="rounded bg-ink-100 p-2 text-xs dark:bg-ink-800">{rows.filter((r) => selected.has(r.id)).map((r) => r.orderNumber).join(', ')}</p>}
        <Field label="Reason (optional)"><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'purge'} onClose={() => setDialog(null)} danger title={`Permanently delete ${count.toLocaleString('en-IN')} order(s)?`} confirmLabel="Delete permanently" loading={bulk.isPending} requireText="DELETE" onConfirm={() => bulk.mutate({ action: 'purge' })}>
        <p>This cannot be undone. The orders and their line items are erased from the CRM database. Shopify is not affected.</p></ConfirmDialog>
      <Modal open={dialog === 'tags'} onClose={() => setDialog(null)} title="Update tags" footer={<><Button variant="secondary" onClick={() => setDialog(null)}>Cancel</Button><Button loading={bulk.isPending} onClick={() => bulk.mutate({ action: 'tags', extra: { add: tagAdd.split(',').map((t) => t.trim()).filter(Boolean), remove: tagRemove.split(',').map((t) => t.trim()).filter(Boolean) } })}>Apply to {count}</Button></>}>
        <div className="space-y-3"><Field label="Add tags" hint="Comma separated"><Input value={tagAdd} onChange={(e) => setTagAdd(e.target.value)} /></Field><Field label="Remove tags"><Input value={tagRemove} onChange={(e) => setTagRemove(e.target.value)} /></Field><p className="text-xs text-ink-500">CRM only — tags are not pushed to Shopify.</p></div></Modal>
      <Modal open={dialog === 'status'} onClose={() => setDialog(null)} title="Update status" footer={<><Button variant="secondary" onClick={() => setDialog(null)}>Cancel</Button><Button loading={bulk.isPending} disabled={!Object.values(bulkStatus).some(Boolean)} onClick={() => bulk.mutate({ action: 'status', extra: Object.fromEntries(Object.entries(bulkStatus).filter(([, v]) => v)) })}>Apply to {count}</Button></>}>
        <div className="space-y-3">
          <Field label="Order status"><Select value={bulkStatus.status} onChange={(e) => setBulkStatus({ ...bulkStatus, status: e.target.value })}><option value="">No change</option>{['OPEN', 'CLOSED', 'CANCELLED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>
          <Field label="Payment status"><Select value={bulkStatus.paymentStatus} onChange={(e) => setBulkStatus({ ...bulkStatus, paymentStatus: e.target.value })}><option value="">No change</option>{['PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUNDED', 'VOIDED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>
          <Field label="Fulfillment status"><Select value={bulkStatus.fulfillmentStatus} onChange={(e) => setBulkStatus({ ...bulkStatus, fulfillmentStatus: e.target.value })}><option value="">No change</option>{['UNFULFILLED', 'PARTIAL', 'FULFILLED'].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>
          <p className="text-xs text-ink-500">CRM only — Shopify is not changed.</p></div></Modal>
    </>
  );
}
