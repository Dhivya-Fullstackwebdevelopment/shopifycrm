import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Navigate,
  useLocation,
  useNavigate
} from 'react-router-dom';

import {
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  PackageCheck,
  RefreshCw,
  ShoppingBag,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  LayoutDashboard,
  Users,
  Webhook,
  ChevronDown
} from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { errMsg } from '../services/api';
import { Button, Field, Input } from '../components/ui';

const schema = z.object({
  email: z.string()
    .min(1, 'Enter your email')
    .email('Enter a valid email'),
  password: z.string()
    .min(1, 'Enter your password')
});

type F = z.infer<typeof schema>;

const demoAccounts = [
  {
    role: 'Admin',
    email: 'admin@crm.local',
    password: 'Admin@12345'
  },
  {
    role: 'Manager',
    email: 'manager@crm.local',
    password: 'Manager@12345'
  },
  {
    role: 'Staff',
    email: 'staff@crm.local',
    password: 'Staff@12345'
  }
];

const features = [
  { icon: LayoutDashboard, label: 'Order Management' },
  { icon: RefreshCw, label: 'Shopify Synchronization' },
  { icon: Users, label: 'Customer Management' },
  { icon: Webhook, label: 'Webhook Integration' }
];

function Logo() {
  return (
    <div className="flex items-center gap-3">
      <svg
        viewBox="0 0 80 80"
        className="h-12 w-12 shrink-0"
        aria-hidden="true"
      >
        <rect width="80" height="80" rx="21" fill="#064e3b" />
        <path d="M20 29L40 18L60 29L40 40Z" fill="#a7f3d0" />
        <path d="M20 29V51L40 63V40Z" fill="#34d399" />
        <path d="M40 40L60 29V51L40 63Z" fill="#10b981" />
        <circle cx="60" cy="57" r="13" fill="#064e3b" />
        <circle cx="60" cy="57" r="10" fill="#ecfdf5" />
        <path
          d="M55 57L59 61L65 53"
          fill="none"
          stroke="#047857"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div>
        <div className="text-xl font-bold tracking-tight">
          OrderSync CRM
        </div>
        <div className="text-xs opacity-70">
          Shopify Order Management
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();

  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [showDemo, setShowDemo] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting }
  } = useForm<F>({
    resolver: zodResolver(schema)
  });

  const redirectTo = (loc.state as any)?.from ?? '/';

  if (user) {
    return <Navigate to={redirectTo} replace />;
  }

  const submit = async (v: F) => {
    setErr('');

    try {
      await login(v.email, v.password);
      nav(redirectTo, { replace: true });
    } catch (e) {
      setErr(errMsg(e));
    }
  };

  const fillDemo = (account: typeof demoAccounts[number]) => {
    setValue('email', account.email, {
      shouldValidate: true
    });

    setValue('password', account.password, {
      shouldValidate: true
    });

    setErr('');
  };

  return (
    <main className="grid min-h-screen bg-slate-50 lg:grid-cols-2">

      {/* LEFT BRANDING SECTION */}

      <section className="relative hidden overflow-hidden
        bg-gradient-to-br from-emerald-950 via-emerald-900
        to-emerald-700 p-12 text-white lg:flex
        lg:flex-col lg:justify-between">

        {/* Background decoration */}

        <div className="pointer-events-none absolute
          -right-32 -top-32 h-96 w-96 rounded-full
          bg-emerald-400/10 blur-3xl" />

        <div className="pointer-events-none absolute
          -bottom-32 -left-32 h-96 w-96 rounded-full
          bg-teal-300/10 blur-3xl" />

        <div className="relative z-10">
          <Logo />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-xl py-10">

          <div className="mb-6 inline-flex items-center
            gap-2 rounded-full border border-white/20
            bg-white/10 px-4 py-2 text-xs font-medium
            text-emerald-100">

            <ShoppingBag className="h-4 w-4" />
            Shopify Integrated CRM
          </div>

          <h1 className="text-4xl font-extrabold
            leading-tight tracking-tight xl:text-5xl">

            Simplify orders.
            <span className="mt-2 block text-emerald-300">
              Synchronize seamlessly.
            </span>
          </h1>

          <p className="mt-5 max-w-lg text-base
            leading-relaxed text-emerald-100/80">

            Manage your Shopify orders, track customers
            and synchronize your store from one powerful
            workspace.
          </p>

          {/* CRM illustration */}



          {/* Features */}

          <div className="mt-7 grid grid-cols-2 gap-4">

            {features.map(({ icon: Icon, label }) => (
              <div
                key={label}
                className="flex items-center gap-2
                  text-sm text-emerald-100"
              >
                <Icon className="h-4 w-4 text-emerald-300" />
                {label}
              </div>
            ))}

          </div>
        </div>

        <div className="relative z-10 flex items-center
          gap-2 border-t border-white/10 pt-5
          text-xs text-emerald-200/70">

          <ShieldCheck className="h-4 w-4" />
          Mini Order Management CRM
        </div>
      </section>

      {/* RIGHT LOGIN SECTION */}

      <section className="relative flex min-h-screen
        flex-col items-center justify-center
        bg-slate-50 px-5 py-12 sm:px-10">

        <div className="mb-8 text-emerald-950 lg:hidden">
          <Logo />
        </div>

        <div className="w-full max-w-md rounded-3xl
          border border-slate-200 bg-white p-7
          shadow-xl shadow-slate-200/50 sm:p-10">

          <div className="mb-7 text-center">

            {/* Center Aligned Lock Icon */}
            <div className="mx-auto mb-5 flex h-14 w-14
    items-center justify-center rounded-2xl
    bg-emerald-50 text-emerald-700">

              <LockKeyhole className="h-6 w-6" />

            </div>

            {/* Center Aligned Heading */}
            <h2 className="text-3xl font-extrabold
    tracking-tight text-slate-900">

              Welcome back!

            </h2>

            {/* Center Aligned Description */}
            <p className="mt-2 text-sm leading-relaxed
    text-slate-500">

              Sign in to access your order management
              workspace.

            </p>

          </div>

          <form
            onSubmit={handleSubmit(submit)}
            className="space-y-5"
            noValidate
          >

            {err && (
              <div
                role="alert"
                className="rounded-xl border
                  border-red-200 bg-red-50 px-4 py-3
                  text-sm text-red-700"
              >
                {err}
              </div>
            )}

            <Field label="Email address" error={errors.email?.message}>

              <div className="relative">

                <Mail className="pointer-events-none
                  absolute left-3 top-1/2 h-4 w-4
                  -translate-y-1/2 text-slate-400" />

                <Input
                  type="email"
                  placeholder="Enter your email"
                  autoComplete="username"
                  autoFocus
                  className="!h-12 !rounded-xl !pl-10
                    !border-slate-200 !bg-slate-50
                    !text-slate-900"
                  {...register('email')}
                />
              </div>
            </Field>

            <Field label="Password" error={errors.password?.message}>

              <div className="relative">

                <LockKeyhole className="pointer-events-none
                  absolute left-3 top-1/2 h-4 w-4
                  -translate-y-1/2 text-slate-400" />

                <Input
                  type={show ? 'text' : 'password'}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="!h-12 !rounded-xl !pl-10
                    !pr-12 !border-slate-200
                    !bg-slate-50 !text-slate-900"
                  {...register('password')}
                />

                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2
                    -translate-y-1/2 text-slate-400
                    hover:text-emerald-700"
                >
                  {show
                    ? <EyeOff className="h-5 w-5" />
                    : <Eye className="h-5 w-5" />
                  }
                </button>

              </div>
            </Field>

            <Button
              type="submit"
              loading={isSubmitting}
              className="!flex !h-12 !w-full !items-center
                !justify-center !gap-2 !rounded-xl
                !bg-emerald-700 !font-semibold !text-white
                hover:!bg-emerald-800"
            >
              Sign in
              <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="rounded-lg bg-ink-100 p-3 text-xs text-ink-600 dark:bg-ink-800 dark:text-ink-300">Demo seed accounts: <b>admin@crm.local</b> / Admin@12345 · <b>manager@crm.local</b> / Manager@12345 · <b>staff@crm.local</b> / Staff@12345</p>
          </form>

          {/* Demo account selector */}

          {import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true' && (
            <div className="mt-6 border-t border-slate-100 pt-5">

              <button
                type="button"
                aria-expanded={showDemo}
                onClick={() => setShowDemo(!showDemo)}
                className="flex w-full items-center
                  justify-between rounded-xl
                  bg-emerald-50 px-4 py-3 text-sm
                  font-medium text-emerald-800"
              >
                <span>Explore demo accounts</span>

                <ChevronDown
                  className={`h-4 w-4 transition-transform ${showDemo ? 'rotate-180' : ''
                    }`}
                />
              </button>

              {showDemo && (
                <div className="mt-3 space-y-2">

                  <p className="text-xs text-slate-500">
                    Select a role to auto-fill credentials.
                  </p>

                  {demoAccounts.map((account) => (
                    <button
                      key={account.role}
                      type="button"
                      onClick={() => fillDemo(account)}
                      className="flex w-full items-center
                        justify-between rounded-xl border
                        border-slate-200 p-3 text-left
                        transition hover:border-emerald-400
                        hover:bg-emerald-50"
                    >
                      <div>
                        <p className="text-sm font-semibold
                          text-slate-800">
                          {account.role}
                        </p>

                        <p className="text-xs text-slate-500">
                          {account.email}
                        </p>
                      </div>

                      <ArrowRight className="h-4 w-4
                        text-emerald-600" />
                    </button>
                  ))}

                </div>
              )}
            </div>
          )}

          <div className="mt-6 flex items-center
            justify-center gap-2 text-xs text-slate-500">

            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Authorized access only
          </div>

        </div>

        <footer className="mt-8 text-center text-xs
          leading-relaxed text-slate-500">

          <p>
            © {new Date().getFullYear()} OrderSync CRM.
            All rights reserved.
          </p>

          <p className="mt-1">
            Shopify Order Management System
          </p>

        </footer>
      </section>
    </main>
  );
}