import { api } from './api';

export interface RangeParams { range: 'today' | '7d' | '30d' | 'month' | 'custom'; from?: string; to?: string }
const g = async <T,>(path: string, p: RangeParams) => (await api.get(`/dashboard/${path}`, { params: p })).data.data as T;
export const dashboardService = {
  stats: (p: RangeParams) => g<{ totalOrders: number; totalRevenue: number; averageOrderValue: number; pendingOrders: number; fulfilledOrders: number; cancelledOrders: number; totalCustomers: number }>('stats', p),
  series: (p: RangeParams) => g<{ date: string; revenue: number; orders: number }[]>('revenue', p),
  distribution: (p: RangeParams) => g<{ status: { name: string; value: number }[]; payment: { name: string; value: number }[]; fulfillment: { name: string; value: number }[] }>('status-distribution', p),
  topProducts: (p: RangeParams) => g<{ name: string; quantity: number; revenue: number }[]>('top-products', p),
  recent: async () => (await api.get('/dashboard/recent')).data.data as { orders: { id: string; orderNumber: string; customerName: string; total: string; currency: string; status: string; paymentStatus: string; orderDate: string }[]; activity: { id: string; message: string; createdAt: string; user: { name: string } | null }[] },
};
