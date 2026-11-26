import { api, download } from './api';
import { BulkResult, Customer, Paged, ShopifyStatus, SyncLog, WebhookEventRow } from '../types';

export const customerService = {
  list: async (params: object) => (await api.get('/customers', { params })).data as Paged<Customer>,
  get: async (id: string) => (await api.get(`/customers/${id}`)).data.data as Customer,
  create: async (b: unknown) => (await api.post('/customers', b)).data.data as Customer,
  update: async (id: string, b: unknown) => (await api.put(`/customers/${id}`, b)).data.data as Customer,
  bulkDelete: async (ids: string[]) => (await api.post('/customers/bulk-delete', { ids })).data.data as BulkResult,
  bulkRestore: async (ids: string[]) => (await api.post('/customers/bulk-restore', { ids })).data.data as BulkResult,
  importCsv: async (file: File) => { const f = new FormData(); f.append('file', file); return (await api.post('/customers/bulk-import', f)).data.data as { totalRows: number; created: number; duplicatesSkipped: number; failed: number; errors: { row: number; message: string }[] }; },
  export: (q?: string) => download('/customers/export', { params: { q }, filename: 'customers.csv' }),
};

export interface ImportField { key: string; label: string; required: boolean }
export interface UploadResult { jobId: string; fileName: string; fileSize: number; totalRows: number; headers: string[]; suggestedMapping: Record<string, string>; sampleRows: Record<string, string>[]; fields: ImportField[] }
export interface PreviewResult { totalRows: number; validRows: number; invalidRows: number; duplicateRows: number; orderCount: number; mappingIssues: { message: string }[]; preview: { row: number; data: Record<string, string>; status: 'valid' | 'invalid' | 'duplicate'; errors: string[] }[]; errors: { row: number; orderNumber?: string; field?: string; message: string; kind: string }[]; errorsTruncated: boolean }
export interface ImportStatus { id: string; status: string; fileName: string; totalRows: number; validRows: number; invalidRows: number; duplicateRows: number; processedRows: number; importedCount: number; updatedCount: number; skippedCount: number; failedCount: number; percent: number; errorMessage: string | null }
export const importService = {
  template: () => download('/imports/template', { filename: 'orders-import-template.csv' }),
  upload: async (file: File, onProgress?: (p: number) => void) => { const f = new FormData(); f.append('file', file); return (await api.post('/imports/upload', f, { onUploadProgress: (e) => onProgress?.(Math.round((e.loaded / (e.total ?? file.size)) * 100)) })).data.data as UploadResult; },
  preview: async (jobId: string, mapping: Record<string, string>, duplicateMode: string) => (await api.post('/imports/preview', { jobId, mapping, duplicateMode })).data.data as PreviewResult,
  confirm: async (jobId: string, mapping: Record<string, string>, duplicateMode: string) => (await api.post('/imports/confirm', { jobId, mapping, duplicateMode })).data.data,
  status: async (id: string) => (await api.get(`/imports/${id}/status`)).data.data as ImportStatus,
  report: (id: string, type: 'errors' | 'failed' | 'success') => download(`/imports/${id}/report`, { params: { type }, filename: `import-${type}-report.csv` }),
};

export const shopifyService = {
  status: async () => (await api.get('/shopify/status')).data.data as ShopifyStatus,
  connect: async (shopDomain: string, accessToken: string) => (await api.post('/shopify/connect', { shopDomain, accessToken })).data.data,
  oauthUrl: async (shopDomain: string) => (await api.post('/shopify/auth/url', { shopDomain })).data.data.url as string,
  disconnect: async () => (await api.post('/shopify/disconnect')).data.data,
  sync: async (mode: 'initial' | 'latest') => (await api.post('/shopify/sync', { mode })).data.data as SyncLog,
  syncLogs: async () => (await api.get('/shopify/sync/logs')).data.data as SyncLog[],
  syncOrders: async (ids: string[]) => (await api.post('/shopify/sync/orders', { ids })).data.data as { requested: number; synced: number; failed: number; skipped: number },
  events: async (params: object) => (await api.get('/webhooks/events', { params })).data as Paged<WebhookEventRow>,
  retryEvent: async (id: string) => (await api.post(`/webhooks/events/${id}/retry`)).data.data as { status: string },
};

export const aiService = {
  status: async () => (await api.get('/ai/status')).data.data as { configured: boolean; model: string | null },
  chat: async (message: string, conversationId?: string) => (await api.post('/ai/chat', { message, conversationId })).data.data as { conversationId: string; answer: string; ai: boolean; toolsUsed: string[] },
  search: async (query: string) => (await api.post('/ai/search', { query })).data as { data: import('../types').OrderRow[]; meta: { interpretedBy: string; filters: Record<string, unknown>; total: number } },
  summary: async (orderId: string) => (await api.post('/ai/order-summary', { orderId })).data.data as { ai: boolean; summary: string; flags: string[]; customerMessage: string | null },
  insights: async () => (await api.get('/ai/insights')).data.data as { ai: boolean; narrative: string; recommendations: string[]; metrics: any },
};
