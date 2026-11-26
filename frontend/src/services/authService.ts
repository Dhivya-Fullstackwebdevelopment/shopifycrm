import { api, tokens } from './api';
import { User } from '../types';

export const authService = {
  async login(email: string, password: string) {
    const { data } = await api.post('/auth/login', { email, password });
    tokens.set(data.data.accessToken, data.data.refreshToken);
    return data.data.user as User;
  },
  async me() { return (await api.get('/auth/me')).data.data as User; },
  async logout() { try { await api.post('/auth/logout'); } finally { tokens.clear(); } },
  async updateProfile(name: string) { return (await api.put('/auth/me', { name })).data.data as User; },
  async changePassword(currentPassword: string, newPassword: string) { await api.post('/auth/change-password', { currentPassword, newPassword }); },
  users: { list: async () => (await api.get('/users')).data.data as User[], create: async (b: unknown) => (await api.post('/users', b)).data.data as User, update: async (id: string, b: unknown) => (await api.put(`/users/${id}`, b)).data.data as User },
};
