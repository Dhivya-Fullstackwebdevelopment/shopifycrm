import { describe, expect, it } from 'vitest';
import { suggestMapping, validateRows, parseDate } from '../../src/modules/imports/import.validate';

const headers = ['Order Number', 'Customer Name', 'Email', 'Product', 'Qty', 'Price', 'Date', 'Currency', 'Payment Status'];
const mapping = suggestMapping(headers);
const row = (o: Record<string, string> = {}) => ({ 'Order Number': 'A1', 'Customer Name': 'Asha', Email: 'a@x.com', Product: 'Kurta', Qty: '2', Price: '100', Date: '2025-01-10', Currency: 'INR', 'Payment Status': 'paid', ...o });

describe('bulk import validation', () => {
  it('auto-maps common headers', () => {
    expect(mapping).toMatchObject({ orderNumber: 'Order Number', customerEmail: 'Email', quantity: 'Qty', unitPrice: 'Price', productName: 'Product' });
  });
  it('accepts valid rows and groups lines of the same order', () => {
    const r = validateRows([row(), row({ Product: 'Scarf', Price: '50' })], mapping);
    expect(r.validRows).toBe(2); expect(r.orders).toHaveLength(1); expect(r.orders[0].items).toHaveLength(2);
  });
  it.each([
    [{ Qty: '-1' }, 'positive'], [{ Qty: 'abc' }, 'not a number'], [{ Price: '-5' }, 'negative'], [{ Price: 'free' }, 'not a number'],
    [{ Email: 'not-an-email' }, 'Invalid email'], [{ 'Order Number': '' }, 'missing'], [{ Date: '32/13/2025' }, 'Invalid date'],
    [{ Currency: 'ZZZ' }, 'Invalid currency'], [{ 'Payment Status': 'maybe' }, 'Invalid payment status'], [{ 'Customer Name': '' }, 'missing'],
  ])('flags %j', (bad, text) => {
    const r = validateRows([row(bad as any)], mapping);
    expect(r.invalidRows).toBe(1); expect(r.orders).toHaveLength(0);
    expect(r.issues.some((i) => i.message.toLowerCase().includes(String(text).toLowerCase()))).toBe(true);
  });
  it('detects exact duplicate rows inside the file', () => {
    const r = validateRows([row(), row()], mapping);
    expect(r.duplicateRows).toBe(1); expect(r.validRows).toBe(1);
  });
  it('rejects a whole order when one of its lines is invalid (no half orders)', () => {
    const r = validateRows([row(), row({ Product: 'Scarf', Qty: '0' })], mapping);
    expect(r.orders).toHaveLength(0); expect(r.invalidRows).toBe(2);
  });
  it('reports incorrect file structure (required column not mapped)', () => {
    const r = validateRows([row()], { ...mapping, orderNumber: undefined });
    expect(r.issues[0].message).toMatch(/not mapped/); expect(r.validRows).toBe(0);
  });
  it('parses DD/MM/YYYY and ISO dates, rejects impossible ones', () => {
    expect(parseDate('15/01/2025')?.toISOString().slice(0, 10)).toBe('2025-01-15');
    expect(parseDate('2025-01-15')).not.toBeNull(); expect(parseDate('31/02/2025')).toBeNull();
  });
});
