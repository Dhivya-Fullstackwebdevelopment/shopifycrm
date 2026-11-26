import { api, download } from './api';
import { BulkResult, OrderDetail, OrderFilters, OrderQuery, OrderRow, Paged, Product } from '../types';

export type Selection = { ids: string[] } | { filter: OrderFilters };
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null)) as T;

export const orderService = {
  list: async (q: OrderQuery) => (await api.get('/orders', { params: clean(q) })).data as Paged<OrderRow>,
  get: async (id: string) => (await api.get(`/orders/${id}`)).data.data as OrderDetail,
  create: async (body: unknown) => (await api.post('/orders', body)).data as { data: OrderDetail; meta: { duplicate: boolean; shopify: boolean } },
  update: async (id: string, body: unknown) => (await api.put(`/orders/${id}`, body)).data.data as OrderDetail,
  remove: async (id: string, reason?: string) => (await api.delete(`/orders/${id}`, { data: { reason } })).data.data as BulkResult,
  addNote: async (id: string, body: string, internal = true) => (await api.post(`/orders/${id}/notes`, { body, internal })).data.data,
  syncOne: async (id: string) => (await api.post(`/orders/${id}/sync`)).data.data as OrderDetail,
  shopifyCancel: async (id: string) => (await api.post(`/orders/${id}/shopify-cancel`)).data.data as OrderDetail,
  bulk: async (action: 'delete' | 'archive' | 'restore' | 'purge' | 'status' | 'tags', sel: Selection, extra: object = {}) => (await api.post(`/orders/bulk-${action}`, { ...sel, ...extra })).data.data as BulkResult,
  exportSelection: (sel: Selection) => download('/orders/bulk-export', { method: 'post', data: sel, filename: 'orders-export.csv' }),
  exportFiltered: (f: OrderFilters) => download('/orders/export', { params: clean(f), filename: 'orders.csv' }),
  products: async (q: string) => (await api.get('/products', { params: { q } })).data.data as Product[],
};
