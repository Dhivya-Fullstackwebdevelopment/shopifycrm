import { describe, expect, it } from 'vitest';
import { parseSearchQuery } from '../../src/modules/ai/nlp';

const now = new Date('2025-03-15T10:00:00Z');
describe('natural-language order search (rule-based translator)', () => {
  it('yesterday', () => expect(parseSearchQuery('Orders created yesterday', now)).toMatchObject({ from: '2025-03-14', to: '2025-03-14' }));
  it('pending above amount', () => expect(parseSearchQuery('Pending orders above 3000', now)).toMatchObject({ status: 'OPEN', fulfillmentStatus: 'UNFULFILLED', minTotal: 3000 }));
  it('rupee amounts with commas', () => expect(parseSearchQuery('Show orders above ₹5,000', now).minTotal).toBe(5000));
  it('city', () => expect(parseSearchQuery('Orders from Chennai', now).city).toBe('Chennai'));
  it('more than N products is an item-count filter, not an amount', () => { const f = parseSearchQuery('Orders with more than 3 products', now); expect(f.minItems).toBe(4); expect(f.minTotal).toBeUndefined(); });
  it('last N days and cancelled', () => expect(parseSearchQuery('cancelled orders in the last 7 days', now)).toMatchObject({ status: 'CANCELLED', from: '2025-03-08' }));
});
