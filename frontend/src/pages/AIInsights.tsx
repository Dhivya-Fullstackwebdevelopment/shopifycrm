import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Send, Sparkles } from 'lucide-react';
import { aiService } from '../services/crmService';
import { errMsg } from '../services/api';
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton, Spinner } from '../components/ui';
import { date, money } from '../utils/format';
import { OrderRow } from '../types';

const prompts = ['How many orders were received this month?', 'Which orders are pending fulfillment?', 'Which products are selling best?', 'Which customers have placed the most orders?', 'Find customers who haven’t ordered recently', 'Identify orders that may need attention'];
interface Msg { role: 'user' | 'assistant'; text: string; fallback?: boolean; tools?: string[] }

export default function AIInsights() {
  const status = useQuery({ queryKey: ['ai-status'], queryFn: aiService.status });
  const insights = useQuery({ queryKey: ['ai-insights'], queryFn: aiService.insights, staleTime: 120_000 });
  const [msgs, setMsgs] = useState<Msg[]>([]); const [text, setText] = useState(''); const [cid, setCid] = useState<string>();
  const [sq, setSq] = useState(''); const end = useRef<HTMLDivElement>(null);
  const chat = useMutation({ mutationFn: (m: string) => aiService.chat(m, cid), onSuccess: (r) => { setCid(r.conversationId); setMsgs((x) => [...x, { role: 'assistant', text: r.answer, fallback: !r.ai, tools: r.toolsUsed }]); }, onError: (e) => setMsgs((x) => [...x, { role: 'assistant', text: errMsg(e), fallback: true }]) });
  const search = useMutation({ mutationFn: (q: string) => aiService.search(q) });
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, chat.isPending]);
  const ask = (m: string) => { if (!m.trim() || chat.isPending) return; setMsgs((x) => [...x, { role: 'user', text: m }]); setText(''); chat.mutate(m); };
  const m = insights.data?.metrics;

  return (
    <>
      <PageHeader title="AI insights" subtitle="Answers are computed from your database through fixed, read-only tools" actions={<Badge value={status.data?.configured ? 'CONNECTED' : 'PENDING'} label={status.data?.configured ? `OpenAI · ${status.data.model}` : 'OpenAI key not set · rule-based mode'} />} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Sales insights" className="lg:col-span-2">
          {insights.isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-4" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-24" /></div> : insights.isError ? <ErrorState message={errMsg(insights.error)} onRetry={() => insights.refetch()} /> : insights.data && m && <div className="space-y-4 p-4 text-sm">
            <p className="leading-relaxed">{insights.data.narrative}</p>{!insights.data.ai && <p className="text-xs text-ink-400">Rule-based summary (AI narrative unavailable).</p>}
            <div className="grid grid-cols-2 gap-2"><div className="rounded-lg bg-ink-50 p-3 dark:bg-ink-800"><p className="text-xs text-ink-500">Revenue, 7 days</p><p className="text-lg font-extrabold">{money(m.last7Days.revenue)}</p><p className={m.revenueChangePct >= 0 ? 'text-xs text-emerald-600' : 'text-xs text-red-600'}>{m.revenueChangePct === null ? 'no prior data' : `${m.revenueChangePct > 0 ? '+' : ''}${m.revenueChangePct}% vs previous`}</p></div><div className="rounded-lg bg-ink-50 p-3 dark:bg-ink-800"><p className="text-xs text-ink-500">Orders, 7 days</p><p className="text-lg font-extrabold">{m.last7Days.orders}</p><p className={m.orderChangePct >= 0 ? 'text-xs text-emerald-600' : 'text-xs text-red-600'}>{m.orderChangePct === null ? 'no prior data' : `${m.orderChangePct > 0 ? '+' : ''}${m.orderChangePct}% vs previous`}</p></div></div>
            <div><p className="mb-1 text-xs font-bold text-ink-500">Needs attention</p>{insights.data.recommendations.length ? <ul className="list-disc space-y-1 pl-5">{insights.data.recommendations.map((r: string) => <li key={r}>{r}</li>)}</ul> : <p className="text-ink-500">Nothing flagged right now.</p>}</div>
            {!!m.topProducts30d.length && <div><p className="mb-1 text-xs font-bold text-ink-500">Best sellers (30 days)</p>{m.topProducts30d.map((p: any) => <div key={p.name} className="flex justify-between py-0.5"><span>{p.name}</span><b>{money(p.revenue)}</b></div>)}</div>}
            {!!m.highValueOrders30d.length && <div><p className="mb-1 text-xs font-bold text-ink-500">High-value orders</p>{m.highValueOrders30d.slice(0, 3).map((o: any) => <div key={o.orderNumber} className="flex justify-between py-0.5"><span>{o.orderNumber}</span><b>{money(o.total, o.currency)}</b></div>)}</div>}
          </div>}
        </Card>
        <Card title="Order assistant" className="flex min-h-[520px] flex-col lg:col-span-3">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {!msgs.length && <div><p className="mb-3 text-sm text-ink-500">Ask about orders, revenue, customers or products. Try:</p><div className="flex flex-wrap gap-2">{prompts.map((p) => <button key={p} onClick={() => ask(p)} className="rounded-full border border-ink-200 px-3 py-1.5 text-left text-xs font-semibold hover:bg-ink-50 dark:border-ink-700 dark:hover:bg-ink-800">{p}</button>)}</div></div>}
            {msgs.map((x, i) => <div key={i} className={x.role === 'user' ? 'flex justify-end' : 'flex'}><div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm ${x.role === 'user' ? 'bg-brand-700 text-white' : 'bg-ink-100 dark:bg-ink-800'}`}>{x.text}{x.fallback && <p className="mt-1 text-[11px] opacity-60">Fallback answer (AI unavailable)</p>}{!!x.tools?.length && <p className="mt-1 text-[11px] opacity-60">Data from: {[...new Set(x.tools)].join(', ')}</p>}</div></div>)}
            {chat.isPending && <div className="flex items-center gap-2 text-sm text-ink-500"><Spinner />Looking at your data…</div>}<div ref={end} />
          </div>
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); ask(text); }} className="flex gap-2 border-t border-ink-100 p-3 dark:border-ink-800"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your orders…" maxLength={500} aria-label="Message" /><Button type="submit" disabled={!text.trim()} loading={chat.isPending}><Send className="h-4 w-4" /></Button></form>
        </Card>
        <Card title="Natural-language order search" className="lg:col-span-5">
          <form onSubmit={(e) => { e.preventDefault(); if (sq.trim()) search.mutate(sq); }} className="flex gap-2 p-4"><Input value={sq} onChange={(e) => setSq(e.target.value)} placeholder="e.g. Pending orders above 3000 · Orders from Chennai · Orders with more than 3 products" aria-label="AI search" /><Button type="submit" loading={search.isPending}><Sparkles className="h-4 w-4" />Search</Button></form>
          {search.isError && <p className="px-4 pb-4 text-sm text-red-600">{errMsg(search.error)}</p>}
          {search.data && <div className="border-t border-ink-100 dark:border-ink-800"><p className="px-4 py-2 text-xs text-ink-500">Interpreted by <b>{search.data.meta.interpretedBy}</b> as filters: <code className="rounded bg-ink-100 px-1.5 py-0.5 dark:bg-ink-800">{JSON.stringify(search.data.meta.filters)}</code> · {search.data.meta.total} match(es)</p>
            {!search.data.data.length ? <EmptyState title="No orders match" /> : <div className="overflow-x-auto"><table className="w-full text-sm"><tbody className="divide-y divide-ink-100 dark:divide-ink-800">{search.data.data.map((o: OrderRow) => <tr key={o.id}><td className="td font-semibold"><Link className="text-brand-700 hover:underline dark:text-brand-300" to={`/orders/${o.id}`}>{o.orderNumber}</Link></td><td className="td">{o.customerName}</td><td className="td text-ink-500">{date(o.orderDate)}</td><td className="td"><Badge value={o.fulfillmentStatus} /></td><td className="td text-right font-semibold">{money(o.total, o.currency)}</td></tr>)}</tbody></table></div>}</div>}
        </Card>
      </div>
    </>
  );
}