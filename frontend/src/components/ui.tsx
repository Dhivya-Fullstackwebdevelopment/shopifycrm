import { ButtonHTMLAttributes, ReactNode, forwardRef, InputHTMLAttributes, SelectHTMLAttributes, useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Loader2, X } from 'lucide-react';
import { cx, human } from '../utils/format';

export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cx('h-4 w-4 animate-spin', className)} />;
export const Skeleton = ({ className }: { className?: string }) => <div className={cx('animate-pulse rounded-md bg-ink-200/70 dark:bg-ink-800', className)} />;

export function Button({ variant = 'primary', loading, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; loading?: boolean }) {
  return <button {...p} disabled={p.disabled || loading} className={cx(`btn-${variant}`, className)}>{loading && <Spinner />}{children}</button>;
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} {...p} className={cx('input', className)} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => <select ref={ref} {...p} className={cx('input pr-8', className)}>{children}</select>);
export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return <label className={cx('block', className)}><span className="mb-1 block text-xs font-semibold text-ink-600 dark:text-ink-300">{label}</span>{children}{hint && !error && <span className="mt-1 block text-xs text-ink-400">{hint}</span>}{error && <span className="mt-1 block text-xs text-red-600" role="alert">{error}</span>}</label>;
}
export const Card = ({ children, className, title, action }: { children: ReactNode; className?: string; title?: string; action?: ReactNode }) => (
  <section className={cx('card', className)}>{(title || action) && <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 dark:border-ink-800"><h3 className="text-sm font-bold">{title}</h3>{action}</div>}{children}</section>
);

const tone: Record<string, string> = {
  PAID: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', FULFILLED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', PROCESSED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', COMPLETED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', CONNECTED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  PENDING: 'bg-amber-50 text-amber-700 ring-amber-600/20', UNFULFILLED: 'bg-amber-50 text-amber-700 ring-amber-600/20', PARTIALLY_PAID: 'bg-amber-50 text-amber-700 ring-amber-600/20', PARTIAL: 'bg-sky-50 text-sky-700 ring-sky-600/20', RECEIVED: 'bg-sky-50 text-sky-700 ring-sky-600/20', RUNNING: 'bg-sky-50 text-sky-700 ring-sky-600/20', OPEN: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  CANCELLED: 'bg-red-50 text-red-700 ring-red-600/20', FAILED: 'bg-red-50 text-red-700 ring-red-600/20', REFUNDED: 'bg-violet-50 text-violet-700 ring-violet-600/20', VOIDED: 'bg-ink-100 text-ink-600 ring-ink-500/20', CLOSED: 'bg-ink-100 text-ink-700 ring-ink-500/20',
  SHOPIFY: 'bg-brand-50 text-brand-700 ring-brand-600/20', CRM: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20', IMPORT: 'bg-ink-100 text-ink-700 ring-ink-500/20',
};
export const Badge = ({ value, label }: { value: string; label?: string }) => <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', tone[value] ?? 'bg-ink-100 text-ink-700 ring-ink-500/20')}>{label ?? human(value)}</span>;

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => { if (!open) return; const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx('card flex max-h-[90vh] w-full flex-col shadow-pop sm:rounded-xl', wide ? 'max-w-3xl' : 'max-w-md')}>
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5 dark:border-ink-800"><h2 className="text-base font-bold">{title}</h2><button onClick={onClose} aria-label="Close" className="rounded p-1 text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-800"><X className="h-4 w-4" /></button></div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-100 px-5 py-3 dark:border-ink-800">{footer}</div>}
      </div>
    </div>
  );
}
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel = 'Confirm', danger, loading, requireText }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean; requireText?: string }) {
  const [typed, setTyped] = useState('');
  useEffect(() => { if (!open) setTyped(''); }, [open]);
  const blocked = !!requireText && typed.trim().toUpperCase() !== requireText.toUpperCase();
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading} disabled={blocked}>{confirmLabel}</Button></>}>
      <div className="flex gap-3">{danger && <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />}<div className="space-y-3 text-sm text-ink-600 dark:text-ink-300">{children}
        {requireText && <Input autoFocus placeholder={`Type ${requireText} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} />}</div></div>
    </Modal>
  );
}
export const EmptyState = ({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) => (
  <div className="flex flex-col items-center px-6 py-14 text-center"><div className="mb-3 rounded-full bg-ink-100 p-3 dark:bg-ink-800"><Inbox className="h-6 w-6 text-ink-400" /></div><p className="font-semibold">{title}</p>{hint && <p className="mt-1 max-w-sm text-sm text-ink-500">{hint}</p>}{action && <div className="mt-4">{action}</div>}</div>
);
export const ErrorState = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="flex flex-col items-center px-6 py-12 text-center"><AlertTriangle className="mb-2 h-6 w-6 text-red-500" /><p className="font-semibold">Couldn’t load this data</p><p className="mt-1 text-sm text-ink-500">{message}</p>{onRetry && <Button variant="secondary" className="mt-4" onClick={onRetry}>Try again</Button>}</div>
);
export function Pagination({ page, totalPages, total, pageSize, onPage, onPageSize }: { page: number; totalPages: number; total: number; pageSize: number; onPage: (p: number) => void; onPageSize?: (n: number) => void }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1, to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 px-4 py-3 text-sm dark:border-ink-800">
      <span className="text-ink-500">{from}–{to} of {total.toLocaleString('en-IN')}</span>
      <div className="flex items-center gap-2">
        {onPageSize && <Select aria-label="Rows per page" className="!w-auto !py-1" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>{[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}</Select>}
        <Button variant="secondary" className="!px-2" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-[4.5rem] text-center text-ink-600 dark:text-ink-300">{page} / {totalPages}</span>
        <Button variant="secondary" className="!px-2" disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}
export const PageHeader = ({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-xl font-extrabold tracking-tight">{title}</h1>{subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}</div><div className="flex flex-wrap gap-2">{actions}</div></div>
);
export const ScopeTag = ({ shopify }: { shopify?: boolean }) => <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', shopify ? 'bg-amber-100 text-amber-800' : 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300')}>{shopify ? 'Affects Shopify' : 'CRM only'}</span>;
