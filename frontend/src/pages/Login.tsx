import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errMsg } from '../services/api';
import { Button, Field, Input } from '../components/ui';

const schema = z.object({ email: z.string().min(1, 'Enter your email').email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });
type F = z.infer<typeof schema>;

export default function Login() {
  const { user, login } = useAuth(); const nav = useNavigate(); const loc = useLocation();
  const [show, setShow] = useState(false); const [err, setErr] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(schema) });
  if (user) return <Navigate to={(loc.state as any)?.from ?? '/'} replace />;
  const submit = async (v: F) => { setErr(''); try { await login(v.email, v.password); nav((loc.state as any)?.from ?? '/', { replace: true }); } catch (e) { setErr(errMsg(e)); } };
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden bg-brand-900 p-12 text-brand-50 lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-2"><div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-400 font-extrabold text-brand-900">L</div><span className="text-lg font-extrabold">Ledgerline</span></div>
        <div><h1 className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">Every Shopify order, one calm ledger.</h1><p className="mt-4 max-w-md text-brand-100/80">Sync, search, import and fix orders in bulk. Ask the assistant what needs attention today.</p></div>
        <p className="text-xs text-brand-200/60">Orders · Customers · Bulk import · Webhooks · AI insights</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={handleSubmit(submit)} className="w-full max-w-sm space-y-4" noValidate>
          <div><h2 className="text-2xl font-extrabold tracking-tight">Sign in</h2><p className="mt-1 text-sm text-ink-500">Use the account provided by your administrator.</p></div>
          {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
          <Field label="Email" error={errors.email?.message}><Input type="email" autoComplete="username" autoFocus {...register('email')} /></Field>
          <Field label="Password" error={errors.password?.message}>
            <div className="relative"><Input type={show ? 'text' : 'password'} autoComplete="current-password" className="pr-10" {...register('password')} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2.5 top-2.5 text-ink-400">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div>
          </Field>
          <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
          <p className="rounded-lg bg-ink-100 p-3 text-xs text-ink-600 dark:bg-ink-800 dark:text-ink-300">Demo seed accounts: <b>admin@crm.local</b> / Admin@12345 · <b>manager@crm.local</b> / Manager@12345 · <b>staff@crm.local</b> / Staff@12345</p>
        </form>
      </div>
    </div>
  );
}
