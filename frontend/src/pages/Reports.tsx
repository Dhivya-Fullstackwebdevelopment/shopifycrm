import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { dashboardService, RangeParams } from '../services/dashboardService';
import { orderService } from '../services/orderService';
import { Button, Card, Input, PageHeader, Skeleton } from '../components/ui';
import { compact, date, human, money } from '../utils/format';

const iso = (d: Date) => d.toISOString().slice(0, 10);
export default function Reports() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86_400_000))); const [to, setTo] = useState(iso(new Date()));
  const p: RangeParams = { range: 'custom', from, to };
  const s = useQuery({ queryKey: ['r-series', from, to], queryFn: () => dashboardService.series(p) });
  const d = useQuery({ queryKey: ['r-dist', from, to], queryFn: () => dashboardService.distribution(p) });
  const t = useQuery({ queryKey: ['r-top', from, to], queryFn: () => dashboardService.topProducts(p) });
  const csv = (name: string, rows: Record<string, unknown>[]) => { const h = Object.keys(rows[0] ?? {}); const body = [h.join(','), ...rows.map((r) => h.map((k) => `"${String(r[k]).replace(/"/g, '""')}"`).join(','))].join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'text/csv' })); a.download = name; a.click(); };
  const total = (k: 'revenue' | 'orders') => s.data?.reduce((x, y) => x + y[k], 0) ?? 0;
  return (
    <>
      <PageHeader title="Reports & analytics" subtitle="Date-wise revenue, status and product reports" actions={<div className="flex items-center gap-2"><Input type="date" aria-label="From" className="!w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /><span className="text-ink-400">to</span><Input type="date" aria-label="To" className="!w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></div>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Revenue & orders by day" className="lg:col-span-2" action={<div className="flex gap-2"><Button variant="secondary" className="!py-1" disabled={!s.data?.length} onClick={() => csv('revenue-by-day.csv', s.data!)}><Download className="h-4 w-4" />Revenue CSV</Button><Button variant="secondary" className="!py-1" onClick={() => orderService.exportFiltered({ from, to })}><Download className="h-4 w-4" />Orders CSV</Button></div>}>
          <div className="grid grid-cols-2 gap-3 p-4 pb-0"><div><p className="text-xs text-ink-500">Revenue (excl. cancelled)</p><p className="text-2xl font-extrabold">{money(total('revenue'))}</p></div><div><p className="text-xs text-ink-500">Orders</p><p className="text-2xl font-extrabold">{total('orders')}</p></div></div>
          <div className="h-72 p-3">{s.isLoading ? <Skeleton className="h-full" /> : <ResponsiveContainer><BarChart data={s.data}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#d9dcda55" /><XAxis dataKey="date" tickFormatter={(x) => x.slice(5)} fontSize={11} minTickGap={20} /><YAxis yAxisId="l" tickFormatter={compact} fontSize={11} width={44} /><YAxis yAxisId="r" orientation="right" allowDecimals={false} fontSize={11} width={30} /><Tooltip labelFormatter={(l: any) => date(String(l))} formatter={(v: any, n: any) => (n === 'Revenue' ? money(v) : v)} /><Legend /><Bar yAxisId="l" name="Revenue" dataKey="revenue" fill="#1d6339" radius={[3, 3, 0, 0]} /><Bar yAxisId="r" name="Orders" dataKey="orders" fill="#e0a526" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>}</div>
        </Card>
        {(['status', 'payment', 'fulfillment'] as const).map((k) => <Card key={k} title={`${human(k)} breakdown`} action={<Button variant="ghost" className="!py-1" disabled={!d.data?.[k].length} onClick={() => csv(`${k}-report.csv`, d.data![k])}><Download className="h-4 w-4" /></Button>}>
          {d.isLoading ? <Skeleton className="m-4 h-24" /> : <ul className="divide-y divide-ink-100 dark:divide-ink-800">{d.data?.[k].map((r) => <li key={r.name} className="flex justify-between px-4 py-2.5 text-sm"><span>{human(r.name)}</span><b>{r.value}</b></li>)}{!d.data?.[k].length && <li className="p-4 text-sm text-ink-500">No data in this range.</li>}</ul>}</Card>)}
        <Card title="Top products" action={<Button variant="ghost" className="!py-1" disabled={!t.data?.length} onClick={() => csv('top-products.csv', t.data!)}><Download className="h-4 w-4" /></Button>}>
          <ul className="divide-y divide-ink-100 dark:divide-ink-800">{t.data?.map((r) => <li key={r.name} className="flex justify-between px-4 py-2.5 text-sm"><span>{r.name} <span className="text-ink-400">× {r.quantity}</span></span><b>{money(r.revenue)}</b></li>)}{!t.data?.length && <li className="p-4 text-sm text-ink-500">No data in this range.</li>}</ul></Card>
      </div>
    </>
  );
}
