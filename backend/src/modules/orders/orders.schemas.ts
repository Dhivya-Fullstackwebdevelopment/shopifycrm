import { z } from 'zod';

export const STATUSES = ['OPEN', 'CLOSED', 'CANCELLED'] as const;
export const PAYMENT = ['PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUNDED', 'VOIDED'] as const;
export const FULFILLMENT = ['UNFULFILLED', 'PARTIAL', 'FULFILLED'] as const;

/** Filters shared by the list endpoint, bulk "select all filtered", exports and AI search. */
export const orderFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT).optional(),
  fulfillmentStatus: z.enum(FULFILLMENT).optional(),
  source: z.enum(['SHOPIFY', 'CRM', 'IMPORT']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  minTotal: z.coerce.number().min(0).optional(),
  maxTotal: z.coerce.number().min(0).optional(),
  city: z.string().trim().max(80).optional(),
  minItems: z.coerce.number().int().min(1).max(100).optional(),
  tag: z.string().trim().max(50).optional(),
  customerId: z.string().optional(),
  view: z.enum(['active', 'archived', 'trash', 'all']).default('active'),
});
export type OrderFilters = z.infer<typeof orderFilterSchema>;

export const orderListSchema = orderFilterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['orderDate', 'total', 'customerName', 'orderNumber']).default('orderDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});

const addressSchema = z.object({
  name: z.string().max(120).optional(), line1: z.string().max(200).optional(), line2: z.string().max(200).optional(),
  city: z.string().max(80).optional(), province: z.string().max(80).optional(), zip: z.string().max(20).optional(),
  country: z.string().max(80).optional(), phone: z.string().max(30).optional(),
});
export type AddressInput = z.infer<typeof addressSchema>;

export const createOrderSchema = z.object({
  customerId: z.string().optional(),
  customer: z.object({ name: z.string().trim().min(1).max(120), email: z.string().email().toLowerCase(), phone: z.string().max(30).optional() }).optional(),
  shippingAddress: addressSchema.optional(),
  billingAddress: addressSchema.optional(),
  items: z.array(z.object({
    productId: z.string().optional(), variantId: z.string().optional(),
    productName: z.string().trim().min(1).max(200), sku: z.string().max(80).optional(),
    quantity: z.number().int().positive().max(10000), unitPrice: z.number().min(0).max(10_000_000),
    discount: z.number().min(0).default(0),
  })).min(1, 'Add at least one line item').max(100),
  discount: z.number().min(0).default(0), tax: z.number().min(0).default(0), shipping: z.number().min(0).default(0),
  currency: z.string().length(3).toUpperCase().default('INR'),
  paymentStatus: z.enum(PAYMENT).default('PENDING'),
  notes: z.string().max(2000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  idempotencyKey: z.string().min(8).max(100).optional(),
  pushToShopify: z.boolean().optional(),
}).refine((v) => v.customerId || v.customer, { message: 'Select an existing customer or enter new customer details', path: ['customer'] });
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const updateOrderSchema = z.object({
  status: z.enum(STATUSES).optional(), paymentStatus: z.enum(PAYMENT).optional(), fulfillmentStatus: z.enum(FULFILLMENT).optional(),
  notes: z.string().max(2000).nullable().optional(), tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  shippingAddress: addressSchema.optional(), billingAddress: addressSchema.optional(),
  customerPhone: z.string().max(30).nullable().optional(),
}).strict();

/** Selection for bulk actions: explicit ids OR "all results matching this filter". */
export const selectionSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(5000).optional(),
  filter: orderFilterSchema.optional(),
}).refine((v) => !!v.ids !== !!v.filter, { message: 'Provide either ids or filter' });
export type Selection = z.infer<typeof selectionSchema>;

export const bulkDeleteSchema = selectionSchema.and(z.object({ reason: z.string().max(300).optional() }));
export const bulkTagsSchema = selectionSchema.and(z.object({ add: z.array(z.string().trim().min(1).max(40)).default([]), remove: z.array(z.string().trim().min(1).max(40)).default([]) }));
export const bulkStatusSchema = selectionSchema.and(z.object({ status: z.enum(STATUSES).optional(), paymentStatus: z.enum(PAYMENT).optional(), fulfillmentStatus: z.enum(FULFILLMENT).optional() }).refine((v) => v.status || v.paymentStatus || v.fulfillmentStatus, 'Choose a status to apply'));
