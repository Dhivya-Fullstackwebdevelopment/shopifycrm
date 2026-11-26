import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { CheckCircle2, Link2, RefreshCw, Unplug } from 'lucide-react';
import { shopifyService } from '../services/crmService';
import { errMsg } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, PageHeader, Pagination, Skeleton } from '../components/ui';
import { dateTime } from '../utils/format';

export default function Shopify() {
  const { can } = useAuth(); const qc = useQueryClient(); const [sp] = useSearchParams();
  const [shop, setShop] = useState(''); const [token, setToken] = useState(''); const [dc, setDc] = useState(false);
  const [page, setPage] = useState(1); const [evStatus, setEvStatus] = useState('');
  const status = useQuery({ queryKey: ['shopify-status'], queryFn: shopifyService.status });
  const logs = useQuery({ queryKey: ['sync-logs'], queryFn: shopifyService.syncLogs, refetchInterval: (q) => (q.state.data?.some((l) => l.status === 'RUNNING') ? 2000 : false) });
  const events = useQuery({ queryKey: ['wh-events', page, evStatus], queryFn: () => shopifyService.events({ page, pageSize: 10, status: evStatus || undefined }), refetchInterval: 15_000 });
  useEffect(() => { if (sp.get('connected')) toast.success('Shopify connected'); if (sp.get('error')) toast.error(sp.get('error')!); }, [sp]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['shopify-status'] }); qc.invalidateQueries({ queryKey: ['sync-logs'] }); qc.invalidateQueries({ queryKey: ['orders'] }); };
  const connect = useMutation({ mutationFn: () => shopifyService.connect(shop, token), onSuccess: (r) => { toast.success(r.webhooksRegistered ? 'Connected. Webhooks registered.' : 'Connected. Webhooks not registered (APP_URL must be https).'); setToken(''); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const oauth = useMutation({ mutationFn: () => shopifyService.oauthUrl(shop), onSuccess: (u) => { window.location.href = u; }, onError: (e) => toast.error(errMsg(e)) });
  const disconnect = useMutation({ mutationFn: shopifyService.disconnect, onSuccess: () => { toast.success('Disconnected. Existing orders were kept.'); setDc(false); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const sync = useMutation({ mutationFn: (m: 'initial' | 'latest') => shopifyService.sync(m), onSuccess: () => { toast.success('Sync started'); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const retry = useMutation({ mutationFn: shopifyService.retryEvent, onSuccess: (r) => { toast[r.status === 'PROCESSED' ? 'success' : 'error'](`Retry ${r.status.toLowerCase()}`); events.refetch(); }, onError: (e) => toast.error(errMsg(e)) });
  const s = status.data;

  return (
    <>
      <PageHeader title="Shopify integration" subtitle="Connection, synchronization and webhook delivery" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Connection">
          {status.isLoading ? <Skeleton className="m-4 h-24" /> : status.isError ? <ErrorState message={errMsg(status.error)} /> : s?.connected ? <div className="space-y-3 p-4 text-sm">
            <p className="flex items-center gap-2 font-bold text-emerald-700"><CheckCircle2 className="h-5 w-5" />Connected to {s.store!.shopDomain}</p>
            <dl className="grid grid-cols-2 gap-y-1.5"><dt className="text-ink-500">Connected</dt><dd>{dateTime(s.store!.connectedAt)}</dd><dt className="text-ink-500">Last sync</dt><dd>{dateTime(s.store!.lastSyncAt)}</dd><dt className="text-ink-500">Webhooks</dt><dd>{s.store!.webhooksRegistered ? 'Registered' : 'Not registered'}</dd><dt className="text-ink-500">Scopes</dt><dd className="break-words text-xs">{s.store!.scopes ?? '—'}</dd></dl>
            {can('MANAGER') && <div className="flex flex-wrap gap-2 pt-1"><Button onClick={() => sync.mutate('latest')} loading={sync.isPending}><RefreshCw className="h-4 w-4" />Sync latest</Button><Button variant="secondary" onClick={() => sync.mutate('initial')}>Full import</Button>{can() && <Button variant="danger" className="ml-auto" onClick={() => setDc(true)}><Unplug className="h-4 w-4" />Disconnect</Button>}</div>}
            <p className="text-xs text-ink-500">The access token is stored encrypted on the server and is never sent to this browser.</p></div> :
            <div className="space-y-3 p-4"><div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><b>Demo mode.</b> No Shopify store is connected. Orders you create stay in the CRM and are labelled source “CRM”.</div>
              {can() ? <><Field label="Store domain"><Input placeholder="my-store.myshopify.com" value={shop} onChange={(e) => setShop(e.target.value)} /></Field>
                <Field label="Admin API access token" hint="From a custom app in your Shopify admin (shpat_…). Sent once over HTTPS and stored encrypted."><Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
                <div className="flex flex-wrap gap-2"><Button onClick={() => connect.mutate()} loading={connect.isPending} disabled={!shop || token.length < 10}><Link2 className="h-4 w-4" />Connect with token</Button><Button variant="secondary" disabled={!shop || !s?.configured.oauth} loading={oauth.isPending} onClick={() => oauth.mutate()} title={s?.configured.oauth ? '' : 'Set SHOPIFY_API_KEY and SHOPIFY_API_SECRET on the server'}>Connect with OAuth</Button></div></> : <p className="text-sm text-ink-500">Ask an administrator to connect a store.</p>}</div>}
        </Card>
        <Card title="Sync history" action={<Button variant="ghost" className="!py-1" onClick={() => logs.refetch()}><RefreshCw className="h-4 w-4" /></Button>}>
          {!logs.data?.length ? <EmptyState title="No syncs yet" hint="Run a sync after connecting a store." /> : <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">{logs.data.map((l) => <li key={l.id} className="px-4 py-2.5 text-sm"><div className="flex items-center justify-between"><span className="font-semibold">{l.type} sync</span><Badge value={l.status} /></div><p className="text-xs text-ink-500">{dateTime(l.startedAt)} · fetched {l.fetched}, new {l.created}, updated {l.updated}, skipped {l.skipped}, failed {l.failed}</p>{l.error && <p className="text-xs text-red-600">{l.error}</p>}</li>)}</ul>}
        </Card>
        <Card title="Webhook history" className="lg:col-span-2" action={<select aria-label="Filter events" className="input !w-auto !py-1" value={evStatus} onChange={(e) => { setEvStatus(e.target.value); setPage(1); }}><option value="">All</option><option value="PROCESSED">Processed</option><option value="FAILED">Failed</option><option value="RECEIVED">Received</option></select>}>
          {events.isError ? <ErrorState message={errMsg(events.error)} onRetry={() => events.refetch()} /> : !events.data?.data.length ? <EmptyState title="No webhook events yet" hint="Orders created or updated in Shopify will appear here once webhooks are registered." /> :
            <div className="overflow-x-auto"><table className="w-full min-w-[720px]"><thead><tr className="border-b border-ink-100 dark:border-ink-800"><th className="th">Event</th><th className="th">Order</th><th className="th">Received</th><th className="th">Status</th><th className="th">Attempts</th><th className="th">Error</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-ink-100 dark:divide-ink-800">{events.data.data.map((e) => <tr key={e.id}><td className="td font-semibold">{e.topic}{e.duplicateCount > 0 && <span className="ml-2 text-xs font-normal text-ink-400">+{e.duplicateCount} duplicate deliveries</span>}</td><td className="td">{e.orderNumber ?? e.shopifyOrderId ?? '—'}</td><td className="td text-ink-500">{dateTime(e.receivedAt)}</td><td className="td"><Badge value={e.status} /></td><td className="td">{e.attempts}</td><td className="td max-w-[260px] truncate text-xs text-red-600" title={e.error ?? ''}>{e.error}</td><td className="td text-right">{e.status === 'FAILED' && can('MANAGER') && <Button variant="secondary" className="!py-1" loading={retry.isPending && retry.variables === e.id} onClick={() => retry.mutate(e.id)}>Retry</Button>}</td></tr>)}</tbody></table></div>}
          {events.data && <Pagination {...events.data.meta} pageSize={10} onPage={setPage} />}
        </Card>
      </div>
      <ConfirmDialog open={dc} onClose={() => setDc(false)} danger title="Disconnect Shopify?" confirmLabel="Disconnect" loading={disconnect.isPending} onConfirm={() => disconnect.mutate()}><p>The stored token is erased and webhook subscriptions are removed. Existing orders stay in the CRM and are not deleted from Shopify.</p></ConfirmDialog>
    </>
  );
}
