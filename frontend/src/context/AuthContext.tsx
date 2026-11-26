import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authService } from '../services/authService';
import { tokens } from '../services/api';
import { Role, User } from '../types';

interface Ctx { user: User | null; loading: boolean; login: (e: string, p: string) => Promise<void>; logout: () => Promise<void>; setUser: (u: User) => void; can: (...roles: Role[]) => boolean }
const AuthCtx = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!tokens.access);
  useEffect(() => { // persistent session after refresh
    if (!tokens.access) return;
    authService.me().then(setUser).catch(() => tokens.clear()).finally(() => setLoading(false));
  }, []);
  useEffect(() => { const h = () => setUser(null); window.addEventListener('auth:logout', h); return () => window.removeEventListener('auth:logout', h); }, []);
  const login = useCallback(async (e: string, p: string) => setUser(await authService.login(e, p)), []);
  const logout = useCallback(async () => { await authService.logout().catch(() => undefined); setUser(null); }, []);
  const can = useCallback((...roles: Role[]) => !!user && (user.role === 'ADMIN' || roles.includes(user.role)), [user]);
  const value = useMemo(() => ({ user, loading, login, logout, setUser, can }), [user, loading, login, logout, can]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
