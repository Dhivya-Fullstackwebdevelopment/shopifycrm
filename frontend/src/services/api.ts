import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { API_BASE_URL } from '../config/apiConfig';

/** Single Axios instance for the whole app. Every service file imports this. */
export const tokens = {
  get access() { return localStorage.getItem('accessToken'); },
  get refresh() { return localStorage.getItem('refreshToken'); },
  set(a: string, r?: string) { localStorage.setItem('accessToken', a); if (r) localStorage.setItem('refreshToken', r); },
  clear() { localStorage.removeItem('accessToken'); localStorage.removeItem('refreshToken'); },
};
export const api = axios.create({ baseURL: API_BASE_URL, headers: { Accept: 'application/json' }, timeout: 60_000 });

api.interceptors.request.use((cfg) => { if (tokens.access) cfg.headers.Authorization = `Bearer ${tokens.access}`; return cfg; });

let refreshing: Promise<string> | null = null;
const doRefresh = () => (refreshing ??= axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken: tokens.refresh }).then((r) => { tokens.set(r.data.data.accessToken, r.data.data.refreshToken); return r.data.data.accessToken as string; }).finally(() => { refreshing = null; }));

api.interceptors.response.use((r) => r, async (error: AxiosError) => {
  const cfg = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
  const isAuthCall = cfg?.url?.includes('/auth/login') || cfg?.url?.includes('/auth/refresh');
  if (error.response?.status === 401 && cfg && !cfg._retry && !isAuthCall && tokens.refresh) {
    cfg._retry = true;
    try { const t = await doRefresh(); cfg.headers.Authorization = `Bearer ${t}`; return api(cfg); } catch { /* fall through */ }
  }
  if (error.response?.status === 401 && !isAuthCall) { tokens.clear(); window.dispatchEvent(new Event('auth:logout')); }
  return Promise.reject(error);
});

export interface ApiErrorInfo { message: string; code?: string; details?: { path: string; message: string }[] }
export function parseError(e: unknown): ApiErrorInfo {
  const err = e as AxiosError<any>;
  if (err?.response?.data?.error) { const x = err.response.data.error; return { message: x.details?.[0] ? `${x.message}: ${x.details[0].path ? x.details[0].path + ' – ' : ''}${x.details[0].message}` : x.message, code: x.code, details: x.details }; }
  if (err?.code === 'ERR_NETWORK') return { message: 'Cannot reach the server. Check your connection or that the API is running.' };
  return { message: (e as Error)?.message ?? 'Something went wrong' };
}
export const errMsg = (e: unknown) => parseError(e).message;

/** Downloads a CSV/blob response with the auth header (plain <a href> cannot send the bearer token). */
export async function download(url: string, opts: { method?: 'get' | 'post'; data?: unknown; params?: unknown; filename: string }) {
  const res = await api.request({ url, method: opts.method ?? 'get', data: opts.data, params: opts.params, responseType: 'blob' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(res.data); a.download = opts.filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
}
