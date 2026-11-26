import { stringify } from 'csv-stringify/sync';

/** Neutralises spreadsheet formula injection (=, +, -, @ prefixes) in exported cells. */
const safe = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
};
export const toCsv = (rows: Record<string, unknown>[], columns: string[]) =>
  stringify(rows.map((r) => columns.map((c) => safe(r[c]))), { header: true, columns });
