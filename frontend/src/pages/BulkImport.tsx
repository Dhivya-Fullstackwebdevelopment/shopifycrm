import { DragEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { importService, ImportStatus, PreviewResult, UploadResult } from '../services/crmService';
import { errMsg } from '../services/api';
import { Badge, Button, Card, PageHeader, Select, Spinner } from '../components/ui';
import { bytes, cx } from '../utils/format';

const MAX_MB = 10; const STEPS = ['Upload', 'Map columns', 'Review', 'Import'];

export default function BulkImport() {
  const qc = useQueryClient(); const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0); const [drag, setDrag] = useState(false); const [fileErr, setFileErr] = useState('');
  const [up, setUp] = useState<UploadResult | null>(null); const [pct, setPct] = useState(0);
  const [mapping, setMapping] = useState<Record<string, string>>({}); const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [pv, setPv] = useState<PreviewResult | null>(null); const [job, setJob] = useState<ImportStatus | null>(null);
  const [rowFilter, setRowFilter] = useState<'all' | 'invalid' | 'duplicate'>('all');

  const upload = useMutation({ mutationFn: (f: File) => importService.upload(f, setPct), onSuccess: (r) => { setUp(r); setMapping(r.suggestedMapping); setStep(1); }, onError: (e) => setFileErr(errMsg(e)) });
  const preview = useMutation({ mutationFn: () => importService.preview(up!.jobId, mapping, mode), onSuccess: (r) => { setPv(r); setStep(2); }, onError: (e) => toast.error(errMsg(e)) });
  const confirm = useMutation({ mutationFn: () => importService.confirm(up!.jobId, mapping, mode), onSuccess: () => setStep(3), onError: (e) => toast.error(errMsg(e)) });

  useEffect(() => { // real-time progress by polling the job
    if (step !== 3 || !up) return; let stop = false;
    const tick = async () => { try { const s = await importService.status(up.jobId); if (stop) return; setJob(s); if (s.status === 'COMPLETED' || s.status === 'FAILED') { qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['d-stats'] }); return; } } catch { /* retry */ } setTimeout(tick, 700); };
    tick(); return () => { stop = true; };
  }, [step, up, qc]);

  const pick = (f?: File) => {
    setFileErr(''); if (!f) return;
    if (!/\.(csv|xlsx)$/i.test(f.name)) return setFileErr('Unsupported file type. Upload a .csv or .xlsx file.');
    if (f.size > MAX_MB * 1048576) return setFileErr(`File is too large (${bytes(f.size)}). Limit is ${MAX_MB} MB.`);
    if (f.size === 0) return setFileErr('The file is empty.');
    setPct(0); upload.mutate(f);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); };
  const reset = () => { setStep(0); setUp(null); setPv(null); setJob(null); setMapping({}); setFileErr(''); };
  const missing = up?.fields.filter((f) => f.required && !mapping[f.key]) ?? [];
  const rows = pv?.preview.filter((r) => rowFilter === 'all' || r.status === rowFilter) ?? [];
  const importable = pv ? pv.validRows + (mode === 'update' ? pv.duplicateRows : 0) : 0;
  const done = job?.status === 'COMPLETED';

  return (
    <>
      <PageHeader title="Bulk import" subtitle="Import orders from CSV or Excel safely, in batches" actions={<Button variant="secondary" onClick={() => importService.template()}><Download className="h-4 w-4" />Sample template</Button>} />
      <ol className="mb-5 flex flex-wrap gap-2 text-sm">{STEPS.map((s, i) => <li key={s} className={cx('flex items-center gap-2 rounded-full px-3 py-1 font-semibold', i === step ? 'bg-brand-700 text-white' : i < step ? 'bg-brand-100 text-brand-800' : 'bg-ink-100 text-ink-500 dark:bg-ink-800')}>{i < step ? <CheckCircle2 className="h-4 w-4" /> : <span className="text-xs">{i + 1}</span>}{s}</li>)}</ol>

      {step === 0 && <Card><div className="p-5">
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop} className={cx('flex flex-col items-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors', drag ? 'border-brand-500 bg-brand-50' : 'border-ink-300 dark:border-ink-700')}>
          {upload.isPending ? <><Spinner className="h-7 w-7" /><p className="mt-3 font-semibold">Uploading and parsing… {pct}%</p></> : <><UploadCloud className="h-9 w-9 text-brand-600" /><p className="mt-3 font-bold">Drag & drop your file here</p><p className="mt-1 text-sm text-ink-500">CSV or XLSX · up to {MAX_MB} MB · header row required</p><input ref={input} hidden type="file" accept=".csv,.xlsx" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} /><Button className="mt-4" onClick={() => input.current?.click()}>Browse files</Button></>}
        </div>
        {fileErr && <p role="alert" className="mt-3 flex items-center gap-2 text-sm text-red-600"><AlertCircle className="h-4 w-4" />{fileErr}</p>}
        <p className="mt-4 text-sm text-ink-500">Rows that share an order number become one order with several line items. Dates may be YYYY-MM-DD or DD/MM/YYYY.</p></div></Card>}

      {step === 1 && up && <Card title="Map columns to CRM fields" action={<span className="flex items-center gap-2 text-xs text-ink-500"><FileSpreadsheet className="h-4 w-4" />{up.fileName} · {bytes(up.fileSize)} · {up.totalRows.toLocaleString('en-IN')} rows</span>}>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">{up.fields.map((f) => <label key={f.key} className="block"><span className="mb-1 block text-xs font-semibold">{f.label}{f.required && <span className="text-red-600"> *</span>}</span>
          <Select value={mapping[f.key] ?? ''} onChange={(e) => setMapping((m) => { const n = { ...m }; if (e.target.value) n[f.key] = e.target.value; else delete n[f.key]; return n; })} className={cx(f.required && !mapping[f.key] && '!border-red-400')}><option value="">— not mapped —</option>{up.headers.map((h) => <option key={h} value={h}>{h}</option>)}</Select></label>)}</div>
        <div className="border-t border-ink-100 p-4 dark:border-ink-800"><p className="mb-2 text-xs font-semibold text-ink-500">First rows of your file</p><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr>{up.headers.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{up.sampleRows.map((r, i) => <tr key={i} className="border-t border-ink-100 dark:border-ink-800">{up.headers.map((h) => <td key={h} className="px-3 py-1.5 whitespace-nowrap">{r[h]}</td>)}</tr>)}</tbody></table></div></div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 p-4 dark:border-ink-800"><div className="flex items-center gap-2 text-sm"><span className="font-semibold">If an order already exists:</span><Select className="!w-auto" value={mode} onChange={(e) => setMode(e.target.value as any)}><option value="skip">Skip it</option><option value="update">Update it</option></Select></div>
          <div className="flex items-center gap-2">{missing.length > 0 && <span className="text-xs text-red-600">Map: {missing.map((m) => m.label).join(', ')}</span>}<Button variant="secondary" onClick={reset}>Start over</Button><Button disabled={missing.length > 0} loading={preview.isPending} onClick={() => preview.mutate()}>Validate & preview</Button></div></div></Card>}

      {step === 2 && pv && up && <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">{[['Total rows', pv.totalRows, ''], ['Valid', pv.validRows, 'text-emerald-700'], ['Invalid', pv.invalidRows, 'text-red-700'], ['Duplicates', pv.duplicateRows, 'text-amber-700']].map(([l, v, c]) => <div key={l as string} className="card p-4"><p className="text-xs font-semibold text-ink-500">{l}</p><p className={cx('text-2xl font-extrabold', c as string)}>{(v as number).toLocaleString('en-IN')}</p></div>)}</div>
        <Card title="Preview" action={<div className="flex gap-1 text-xs font-semibold">{(['all', 'invalid', 'duplicate'] as const).map((k) => <button key={k} onClick={() => setRowFilter(k)} className={cx('rounded-md px-2.5 py-1', rowFilter === k ? 'bg-brand-700 text-white' : 'bg-ink-100 text-ink-600 dark:bg-ink-800')}>{k}</button>)}</div>}>
          <div className="max-h-[420px] overflow-auto"><table className="w-full min-w-[800px] text-xs"><thead className="sticky top-0 bg-white dark:bg-ink-900"><tr><th className="th">Row</th><th className="th">Status</th>{up.headers.slice(0, 7).map((h) => <th key={h} className="th">{h}</th>)}<th className="th">Issues</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.row} className={cx('border-t border-ink-100 dark:border-ink-800', r.status === 'invalid' && 'bg-red-50/70 dark:bg-red-900/10', r.status === 'duplicate' && 'bg-amber-50/70 dark:bg-amber-900/10')}><td className="px-3 py-1.5 font-semibold">{r.row}</td><td className="px-3"><Badge value={r.status === 'valid' ? 'COMPLETED' : r.status === 'invalid' ? 'FAILED' : 'PENDING'} label={r.status} /></td>{up.headers.slice(0, 7).map((h) => <td key={h} className="max-w-[160px] truncate px-3">{r.data[h]}</td>)}<td className="px-3 text-red-700 dark:text-red-400">{r.errors.join(' · ')}</td></tr>)}</tbody></table>{!rows.length && <p className="p-6 text-center text-sm text-ink-500">No rows in this view.</p>}</div>
          {pv.totalRows > 200 && <p className="border-t border-ink-100 px-4 py-2 text-xs text-ink-500 dark:border-ink-800">Showing the first 200 rows. Validation covers all {pv.totalRows.toLocaleString('en-IN')} rows.</p>}</Card>
        {pv.mappingIssues.length > 0 && <p className="text-sm text-red-600">{pv.mappingIssues.map((m) => m.message).join('. ')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2"><Button variant="secondary" onClick={() => setStep(1)}>← Fix mapping</Button>
          <div className="flex items-center gap-2 text-sm"><span className="text-ink-500">{pv.invalidRows > 0 ? `${pv.invalidRows} invalid row(s) will be skipped and reported.` : 'All rows are valid.'}</span><Button disabled={importable === 0} loading={confirm.isPending} onClick={() => confirm.mutate()}>Import {pv.orderCount ? `${pv.orderCount.toLocaleString('en-IN')} order(s)` : ''}</Button></div></div></div>}

      {step === 3 && <Card title={done ? 'Import complete' : 'Importing…'}><div className="space-y-4 p-5">
        <div><div className="mb-1 flex justify-between text-sm font-semibold"><span>{job?.status === 'FAILED' ? 'Failed' : done ? 'Finished' : 'Processing in safe batches'}</span><span>{job?.percent ?? 0}%</span></div><div className="h-2.5 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800"><div className={cx('h-full rounded-full transition-all', job?.status === 'FAILED' ? 'bg-red-500' : 'bg-brand-600')} style={{ width: `${job?.percent ?? 0}%` }} /></div></div>
        {job?.errorMessage && <p className="text-sm text-red-600">{job.errorMessage}</p>}
        {job && <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">{[['Total rows', job.totalRows], ['Imported', job.importedCount], ['Updated', job.updatedCount], ['Skipped', job.skippedCount], ['Failed', job.failedCount], ['Duplicates', job.duplicateRows]].map(([l, v]) => <div key={l as string} className="rounded-lg bg-ink-50 p-3 dark:bg-ink-800"><p className="text-xs text-ink-500">{l}</p><p className="text-xl font-extrabold">{v}</p></div>)}</div>}
        {done && <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => importService.report(up!.jobId, 'success')}><Download className="h-4 w-4" />Successful records</Button><Button variant="secondary" onClick={() => importService.report(up!.jobId, 'failed')}><Download className="h-4 w-4" />Failed records</Button><Button variant="secondary" onClick={() => importService.report(up!.jobId, 'errors')}><Download className="h-4 w-4" />Error report (row & reason)</Button><Button className="ml-auto" onClick={reset}>Import another file</Button></div>}
      </div></Card>}
    </>
  );
}
