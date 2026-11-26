import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { AppError } from '../../utils/http';

export class ShopifyError extends AppError {
  constructor(status: number, message: string, public shopifyStatus?: number) {
    super(status, message, 'SHOPIFY_ERROR');
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Minimal Shopify Admin REST client.
 *  - retries 429 (honours Retry-After), 5xx and network errors with exponential backoff
 *  - cursor pagination via the Link header
 *  - maps Shopify failures to AppError(502/429) so callers never see raw fetch errors
 */
export class ShopifyClient {
  constructor(private shop: string, private token: string, private maxRetries = 4) {}
  private base = () => `https://${this.shop}/admin/api/${env.SHOPIFY_API_VERSION}`;

  async request<T = any>(method: string, path: string, opts: { query?: Record<string, string | number | undefined>; body?: unknown } = {}): Promise<{ data: T; headers: Headers }> {
    const url = new URL(path.startsWith('http') ? path : `${this.base()}${path}`);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fetch(url, {
          method,
          headers: { 'X-Shopify-Access-Token': this.token, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        if (res.status === 429 || res.status >= 500) {
          const retryAfter = Number(res.headers.get('Retry-After')) || 0;
          if (attempt < this.maxRetries) {
            const wait = retryAfter ? retryAfter * 1000 : Math.min(8000, 500 * 2 ** attempt);
            logger.warn('Shopify retry', { status: res.status, attempt, wait });
            await sleep(wait);
            continue;
          }
          throw new ShopifyError(res.status === 429 ? 429 : 502, res.status === 429 ? 'Shopify rate limit exceeded, try again shortly' : `Shopify is unavailable (${res.status})`, res.status);
        }
        const text = await res.text();
        const data = text ? JSON.parse(text) : {};
        if (!res.ok) {
          const msg = typeof data.errors === 'string' ? data.errors : JSON.stringify(data.errors ?? data);
          const status = res.status === 401 || res.status === 403 ? 502 : res.status === 404 ? 404 : 422;
          throw new ShopifyError(status, `Shopify rejected the request (${res.status}): ${msg}`.slice(0, 500), res.status);
        }
        return { data: data as T, headers: res.headers };
      } catch (e) {
        if (e instanceof ShopifyError) throw e;
        lastErr = e;
        if (attempt < this.maxRetries) { await sleep(Math.min(8000, 500 * 2 ** attempt)); continue; }
      }
    }
    throw new ShopifyError(502, `Could not reach Shopify: ${(lastErr as Error)?.message ?? 'network error'}`);
  }

  /** Async-iterates pages of a list endpoint (e.g. 'orders' under /orders.json). */
  async *paginate<T = any>(path: string, key: string, query: Record<string, string | number | undefined> = {}): AsyncGenerator<T[]> {
    let next: string | null = null;
    let first = true;
    while (first || next) {
      const { data, headers }: { data: any; headers: Headers } = first
        ? await this.request('GET', path, { query: { limit: 250, ...query } })
        : await this.request('GET', next!);
      first = false;
      yield (data[key] ?? []) as T[];
      const link = headers.get('link');
      next = link?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
    }
  }
}
