import { beforeEach, describe, expect, it } from 'vitest';
import { api, makeUser, orderBody, reset } from './helpers';
import { __setClient } from '../../src/modules/ai/ai.service';

beforeEach(reset);
describe('AI endpoints degrade gracefully', () => {
  it('chat falls back to database answer when OpenAI fails', async () => {
    process.env.OPENAI_API_KEY = 'sk-test';
    const { env } = await import('../../src/config/env'); (env as any).OPENAI_API_KEY = 'sk-test';
    __setClient({ chat: { completions: { create: async () => { throw new Error('boom'); } } } } as any);
    const { auth } = await makeUser();
    await api().post('/api/orders').set(auth).send(orderBody());
    const r = await api().post('/api/ai/chat').set(auth).send({ message: 'How many orders today?' });
    expect(r.status).toBe(200); expect(r.body.data.ai).toBe(false); expect(r.body.data.answer).toContain('1 matching order');
    (env as any).OPENAI_API_KEY = undefined; __setClient(null);
  });
  it('AI search works without OpenAI via the rule-based translator', async () => {
    const { auth } = await makeUser();
    await api().post('/api/orders').set(auth).send(orderBody({ items: [{ productName: 'Big', quantity: 1, unitPrice: 9000 }] }));
    const r = await api().post('/api/ai/search').set(auth).send({ query: 'orders above 5000' });
    expect(r.body.meta.interpretedBy).toBe('rules'); expect(r.body.data).toHaveLength(1);
  });
});
