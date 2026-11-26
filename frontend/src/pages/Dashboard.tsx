import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dashboardService, RangeParams } from '../services/dashboardService';
import { Badge, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton } from '../components/ui';
import { compact, cx, date, dateTime, human, money } from '../utils/format';
import { errMsg } from '../services/api';

const ranges: { v: RangeParams['range']; l: string }[] = [{ v: 'today', l: 'Today' }, { v: '7d', l: 'Last 7 days' }, { v: '30d', l: 'Last 30 days' }, { v: 'month', l: 'This month' }, { v: 'custom', l: 'Custom' }];
const PIE = ['#1d6339', '#e0a526', '#c2410c', '#4b6cb7', '#8a918d'];

export default function Dashboard() {
  const [range, setRange] = useState<RangeParams['range']>('30d');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const p: RangeParams = { range, from: from || undefined, to: to || undefined };
  const ready = range !== 'custom' || (!!from && !!to);
  const key = [range, from, to];
  const stats = useQuery({ queryKey: ['d-stats', ...key], queryFn: () => dashboardService.stats(p), enabled: ready });
  const series = useQuery({ queryKey: ['d-series', ...key], queryFn: () => dashboardService.series(p), enabled: ready });
  const dist = useQuery({ queryKey: ['d-dist', ...key], queryFn: () => dashboardService.distribution(p), enabled: ready });
  const top = useQuery({ queryKey: ['d-top', ...key], queryFn: () => dashboardService.topProducts(p), enabled: ready });
  const recent = useQuery({ queryKey: ['d-recent'], queryFn: dashboardService.recent });
  const s = stats.data;
  const cards = [
    { l: 'Total revenue', v: s && money(s.totalRevenue), big: true }, { l: 'Total orders', v: s?.totalOrders }, { l: 'Average order value', v: s && money(s.averageOrderValue) },
    { l: 'Pending fulfillment', v: s?.pendingOrders }, { l: 'Fulfilled', v: s?.fulfilledOrders }, { l: 'Cancelled', v: s?.cancelledOrders }, { l: 'Customers', v: s?.totalCustomers },
  ];
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live figures from your order database" actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-ink-200 bg-white p-0.5 dark:border-ink-700 dark:bg-ink-900" role="tablist">
            {ranges.map((r) => <button key={r.v} role="tab" aria-selected={range === r.v} onClick={() => setRange(r.v)} className={cx('rounded-md px-3 py-1.5 text-xs font-semibold', range === r.v ? 'bg-brand-700 text-white' : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800')}>{r.l}</button>)}
          </div>
          {range === 'custom' && <><Input type="date" aria-label="From" className="!w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /><Input type="date" aria-label="To" className="!w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></>}
        </div>} />
      {stats.isError ? <Card><ErrorState message={errMsg(stats.error)} onRetry={() => stats.refetch()} /></Card> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c, i) => <div key={c.l} className={cx('card p-4', i === 0 && 'lg:col-span-2 border-brand-200 bg-brand-50 dark:border-brand-800 dark:bg-brand-900/40')}>
            <p className="text-xs font-semibold text-ink-500">{c.l}</p>{stats.isLoading || !ready ? <Skeleton className="mt-2 h-7 w-24" /> : <p className={cx('mt-1 font-extrabold tracking-tight', i === 0 ? 'text-3xl text-brand-800 dark:text-brand-200' : 'text-2xl')}>{c.v ?? 0}</p>}</div>)}
        </div>)}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Revenue" className="lg:col-span-2">
          <div className="h-64 p-3">{series.isLoading ? <Skeleton className="h-full w-full" /> : <ResponsiveContainer><AreaChart data={series.data}><defs><linearGradient id="rv" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1d6339" stopOpacity={0.25} /><stop offset="100%" stopColor="#1d6339" stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#d9dcda55" /><XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} /><YAxis tickFormatter={compact} fontSize={11} tickLine={false} axisLine={false} width={44} />
            <Tooltip formatter={(v: any) => money(v)} labelFormatter={(l: any) => date(String(l))} /><Area type="monotone" dataKey="revenue" stroke="#1d6339" strokeWidth={2} fill="url(#rv)" /></AreaChart></ResponsiveContainer>}</div>
        </Card>
        <Card title="Order status">
          <div className="h-64 p-3">{dist.isLoading ? <Skeleton className="h-full w-full" /> : !dist.data?.fulfillment.length ? <EmptyState title="No orders in range" /> : <ResponsiveContainer><PieChart><Pie data={dist.data.fulfillment.map((d) => ({ ...d, name: human(d.name) }))} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>{dist.data.fulfillment.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>}</div>
          <div className="flex flex-wrap justify-center gap-3 px-3 pb-3 text-xs">{dist.data?.fulfillment.map((d, i) => <span key={d.name} className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: PIE[i % PIE.length] }} />{human(d.name)} · {d.value}</span>)}</div>
        </Card>
        <Card title="Orders over time" className="lg:col-span-2">
          <div className="h-56 p-3">{series.isLoading ? <Skeleton className="h-full w-full" /> : <ResponsiveContainer><BarChart data={series.data}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#d9dcda55" /><XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} /><YAxis allowDecimals={false} fontSize={11} tickLine={false} axisLine={false} width={30} /><Tooltip labelFormatter={(l: any) => date(String(l))} /><Bar dataKey="orders" fill="#459a66" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>}</div>
        </Card>
        <Card title="Top-selling products">
          {top.isLoading ? <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)}</div> : !top.data?.length ? <EmptyState title="No sales yet" /> :
            <ul className="divide-y divide-ink-100 dark:divide-ink-800">{top.data.map((t, i) => <li key={t.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"><span className="flex min-w-0 items-center gap-2.5"><span className="w-4 text-xs font-bold text-ink-400">{i + 1}</span><span className="truncate font-semibold">{t.name}</span></span><span className="shrink-0 text-right"><b>{money(t.revenue)}</b><span className="block text-xs text-ink-500">{t.quantity} units</span></span></li>)}</ul>}
        </Card>
        <Card title="Recent orders" className="lg:col-span-2" action={<Link to="/orders" className="text-xs font-semibold text-brand-700 dark:text-brand-300">View all</Link>}>
          {recent.isLoading ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8" />)}</div> : !recent.data?.orders.length ? <EmptyState title="No orders yet" hint="Create an order, import a file or connect Shopify." /> :
            <div className="overflow-x-auto"><table className="w-full"><tbody className="divide-y divide-ink-100 dark:divide-ink-800">{recent.data.orders.map((o) => <tr key={o.id} className="hover:bg-ink-50 dark:hover:bg-ink-800/50"><td className="td font-semibold"><Link to={`/orders/${o.id}`} className="text-brand-700 hover:underline dark:text-brand-300">{o.orderNumber}</Link></td><td className="td">{o.customerName}</td><td className="td text-ink-500">{date(o.orderDate)}</td><td className="td"><Badge value={o.paymentStatus} /></td><td className="td text-right font-semibold">{money(o.total, o.currency)}</td></tr>)}</tbody></table></div>}
        </Card>
        <Card title="Recent activity">
          {!recent.data?.activity.length ? <EmptyState title="No activity yet" /> : <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">{recent.data.activity.map((a) => <li key={a.id} className="px-4 py-2.5 text-sm"><p>{a.message}</p><p className="text-xs text-ink-500">{a.user?.name ?? 'System'} · {dateTime(a.createdAt)}</p></li>)}</ul>}
        </Card>
      </div>
    </>
  );
}
