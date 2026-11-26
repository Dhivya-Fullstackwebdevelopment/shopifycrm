export type Role = 'ADMIN' | 'MANAGER' | 'STAFF';
export interface User { id: string; email: string; name: string; role: Role; isActive?: boolean; createdAt?: string }
export type OrderStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';
export type PaymentStatus = 'PENDING' | 'PAID' | 'PARTIALLY_PAID' | 'REFUNDED' | 'VOIDED';
export type FulfillmentStatus = 'UNFULFILLED' | 'PARTIAL' | 'FULFILLED';
export type OrderSource = 'SHOPIFY' | 'CRM' | 'IMPORT';
export interface Meta { page: number; pageSize: number; total: number; totalPages: number; [k: string]: unknown }
export interface Paged<T> { data: T[]; meta: Meta }
export interface Address { id?: string; name?: string | null; line1?: string | null; line2?: string | null; city?: string | null; province?: string | null; zip?: string | null; country?: string | null; phone?: string | null }
export interface OrderItem { id: string; productName: string; variantTitle?: string | null; sku?: string | null; shopifyProductId?: string | null; shopifyVariantId?: string | null; quantity: number; unitPrice: string; discount: string; total: string }
export interface OrderRow {
  id: string; orderNumber: string; shopifyOrderId: string | null; customerName: string; customerEmail: string | null; orderDate: string; currency: string; total: string;
  status: OrderStatus; paymentStatus: PaymentStatus; fulfillmentStatus: FulfillmentStatus; source: OrderSource; tags: string[]; archivedAt: string | null; deletedAt: string | null;
  items: { id: string; productName: string; sku: string | null; quantity: number }[];
}
export interface OrderDetail extends Omit<OrderRow, 'items'> {
  customerPhone: string | null; customerId: string | null; subtotal: string; discount: string; tax: string; shipping: string; notes: string | null; deleteReason: string | null; createdAt: string; updatedAt: string; shopifyUpdatedAt: string | null;
  items: OrderItem[]; shippingAddress: Address | null; billingAddress: Address | null; store: { shopDomain: string } | null;
  orderNotes: { id: string; body: string; internal: boolean; createdAt: string; author: { name: string } | null }[];
  activity: { id: string; message: string; createdAt: string; user: { name: string } | null }[];
  webhooks: { id: string; topic: string; status: string; attempts: number; error: string | null; receivedAt: string; processedAt: string | null }[];
}
export interface OrderFilters { q?: string; status?: string; paymentStatus?: string; fulfillmentStatus?: string; source?: string; from?: string; to?: string; minTotal?: number; maxTotal?: number; city?: string; minItems?: number; tag?: string; view?: 'active' | 'archived' | 'trash' | 'all' }
export interface OrderQuery extends OrderFilters { page: number; pageSize: number; sortBy: string; sortDir: 'asc' | 'desc' }
export interface Customer { id: string; name: string; email: string | null; phone: string | null; notes?: string | null; createdAt: string; totalOrders: number; totalSpent: number; lastOrderAt: string | null; shopifyCustomerId?: string | null }
export interface BulkResult { requested: number; affected: number; skipped: number; failed: number }
export interface Product { id: string; title: string; variants: { id: string; title: string; sku: string | null; price: string; shopifyVariantId: string | null }[] }
export interface ShopifyStatus { connected: boolean; mode: 'demo' | 'live'; configured: { oauth: boolean; webhookSecret: boolean }; store: null | { id: string; shopDomain: string; scopes: string | null; connectedAt: string; lastSyncAt: string | null; webhooksRegistered: boolean } }
export interface SyncLog { id: string; type: string; status: string; fetched: number; created: number; updated: number; skipped: number; failed: number; error: string | null; startedAt: string; finishedAt: string | null }
export interface WebhookEventRow { id: string; topic: string; shopDomain: string | null; shopifyOrderId: string | null; orderNumber: string | null; status: 'RECEIVED' | 'PROCESSED' | 'FAILED'; attempts: number; error: string | null; receivedAt: string; processedAt: string | null; duplicateCount: number }
