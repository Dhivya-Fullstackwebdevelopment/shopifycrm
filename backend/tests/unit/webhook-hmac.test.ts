import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { verifyShopifyHmac } from '../../src/modules/webhooks/webhooks.service';
import { verifyOAuthHmac } from '../../src/modules/shopify/shopify.service';

const sign = (body: Buffer, secret: string) => crypto.createHmac('sha256', secret).update(body).digest('base64');
describe('webhook HMAC verification', () => {
  const body = Buffer.from(JSON.stringify({ id: 1, name: '#1001' }));
  it('accepts a valid signature computed over the raw body', () => expect(verifyShopifyHmac(body, sign(body, 's3cret'), 's3cret')).toBe(true));
  it('rejects a tampered body', () => expect(verifyShopifyHmac(Buffer.from('{"id":2}'), sign(body, 's3cret'), 's3cret')).toBe(false));
  it('rejects a wrong secret, missing header or missing secret', () => {
    expect(verifyShopifyHmac(body, sign(body, 'other'), 's3cret')).toBe(false);
    expect(verifyShopifyHmac(body, undefined, 's3cret')).toBe(false);
    expect(verifyShopifyHmac(body, sign(body, 's3cret'), undefined)).toBe(false);
  });
  it('is sensitive to whitespace (raw bytes, not re-serialised JSON)', () => {
    const spaced = Buffer.from('{ "id": 1, "name": "#1001" }');
    expect(verifyShopifyHmac(spaced, sign(body, 's3cret'), 's3cret')).toBe(false);
  });
  it('verifies OAuth callback signatures', () => {
    const q = { code: 'abc', shop: 'x.myshopify.com', state: 'st', timestamp: '1' };
    const msg = Object.entries(q).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&');
    const hmac = crypto.createHmac('sha256', 'k').update(msg).digest('hex');
    expect(verifyOAuthHmac({ ...q, hmac }, 'k')).toBe(true);
    expect(verifyOAuthHmac({ ...q, shop: 'evil.myshopify.com', hmac }, 'k')).toBe(false);
  });
});
