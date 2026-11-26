import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { authService } from '../services/authService';
import { errMsg } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from '../components/ui';
import { dateTime, human } from '../utils/format';

const newPw = z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number');
const pw = z.object({ currentPassword: z.string().min(1, 'Required'), newPassword: newPw, confirm: z.string() }).refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
const nu = z.object({ name: z.string().trim().min(1, 'Required'), email: z.string().email(), password: newPw, role: z.enum(['ADMIN', 'MANAGER', 'STAFF']) });

export default function Settings() {
  const { user, setUser, can } = useAuth(); const qc = useQueryClient(); const [open, setOpen] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const prof = useMutation({ mutationFn: () => authService.updateProfile(name), onSuccess: (u) => { setUser(u); toast.success('Profile updated'); }, onError: (e) => toast.error(errMsg(e)) });
  const f = useForm<z.infer<typeof pw>>({ resolver: zodResolver(pw) });
  const change = useMutation({ mutationFn: (v: z.infer<typeof pw>) => authService.changePassword(v.currentPassword, v.newPassword), onSuccess: () => { toast.success('Password changed'); f.reset(); }, onError: (e) => toast.error(errMsg(e)) });
  const users = useQuery({ queryKey: ['users'], queryFn: authService.users.list, enabled: can() });
  const nf = useForm<z.infer<typeof nu>>({ resolver: zodResolver(nu), defaultValues: { role: 'STAFF' } });
  const create = useMutation({ mutationFn: (v: z.infer<typeof nu>) => authService.users.create(v), onSuccess: () => { toast.success('User created'); setOpen(false); nf.reset(); qc.invalidateQueries({ queryKey: ['users'] }); }, onError: (e) => toast.error(errMsg(e)) });
  const upd = useMutation({ mutationFn: (a: { id: string; body: object }) => authService.users.update(a.id, a.body), onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }), onError: (e) => toast.error(errMsg(e)) });
  return (
    <>
      <PageHeader title="Settings" subtitle={`Signed in as ${user?.email} · ${human(user?.role ?? '')}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Profile"><div className="space-y-3 p-4"><Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Email"><Input value={user?.email} disabled /></Field><Button loading={prof.isPending} disabled={!name.trim() || name === user?.name} onClick={() => prof.mutate()}>Save profile</Button></div></Card>
        <Card title="Change password"><form className="space-y-3 p-4" onSubmit={f.handleSubmit((v) => change.mutate(v))} noValidate>
          <Field label="Current password" error={f.formState.errors.currentPassword?.message}><Input type="password" autoComplete="current-password" {...f.register('currentPassword')} /></Field>
          <Field label="New password" error={f.formState.errors.newPassword?.message}><Input type="password" autoComplete="new-password" {...f.register('newPassword')} /></Field>
          <Field label="Confirm new password" error={f.formState.errors.confirm?.message}><Input type="password" autoComplete="new-password" {...f.register('confirm')} /></Field><Button type="submit" loading={change.isPending}>Update password</Button></form></Card>
        {can() && <Card title="Team & roles" className="lg:col-span-2" action={<Button className="!py-1" onClick={() => setOpen(true)}>Add user</Button>}>
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-ink-100 dark:border-ink-800"><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Status</th><th className="th">Created</th></tr></thead>
            <tbody className="divide-y divide-ink-100 dark:divide-ink-800">{users.data?.map((u) => <tr key={u.id}><td className="td font-semibold">{u.name}</td><td className="td text-ink-500">{u.email}</td><td className="td"><Select aria-label="Role" className="!w-auto !py-1" disabled={u.id === user?.id} value={u.role} onChange={(e) => upd.mutate({ id: u.id, body: { role: e.target.value } })}>{['ADMIN', 'MANAGER', 'STAFF'].map((r) => <option key={r}>{r}</option>)}</Select></td><td className="td">{u.id === user?.id ? <Badge value="CONNECTED" label="You" /> : <button onClick={() => upd.mutate({ id: u.id, body: { isActive: !u.isActive } })}><Badge value={u.isActive ? 'CONNECTED' : 'VOIDED'} label={u.isActive ? 'Active' : 'Disabled'} /></button>}</td><td className="td text-ink-500">{dateTime(u.createdAt)}</td></tr>)}</tbody></table></div>
          <p className="border-t border-ink-100 px-4 py-3 text-xs text-ink-500 dark:border-ink-800">Admin: everything · Manager: orders, bulk actions, imports, Shopify sync · Staff: view, create orders, update fulfillment status and notes.</p></Card>}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Add user" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={create.isPending} onClick={nf.handleSubmit((v) => create.mutate(v))}>Create</Button></>}>
        <div className="space-y-3"><Field label="Name" error={nf.formState.errors.name?.message}><Input {...nf.register('name')} /></Field><Field label="Email" error={nf.formState.errors.email?.message}><Input type="email" {...nf.register('email')} /></Field><Field label="Temporary password" error={nf.formState.errors.password?.message}><Input type="password" autoComplete="new-password" {...nf.register('password')} /></Field><Field label="Role"><Select {...nf.register('role')}><option>STAFF</option><option>MANAGER</option><option>ADMIN</option></Select></Field></div></Modal>
    </>
  );
}
