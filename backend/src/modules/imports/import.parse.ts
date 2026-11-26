import ExcelJS from 'exceljs';
import { parse } from 'csv-parse/sync';
import { AppError } from '../../utils/http';
import { RawRow } from './import.validate';

const cellText = (v: any): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if ('richText' in v) return v.richText.map((t: any) => t.text).join('');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v).trim();
};

/** Parses CSV or XLSX into header list + string rows. Never executes formulas/macros. */
export async function parseUpload(buf: Buffer, fileName: string, maxRows: number): Promise<{ headers: string[]; rows: RawRow[] }> {
  const isXlsx = /\.xlsx$/i.test(fileName);
  let table: string[][];
  try {
    if (isXlsx) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as any);
      const ws = wb.worksheets[0];
      if (!ws) throw new Error('empty workbook');
      table = [];
      ws.eachRow({ includeEmpty: false }, (row) => { const vals = (row.values as any[]).slice(1); table.push(vals.map(cellText)); });
    } else {
      table = parse(buf, { bom: true, skip_empty_lines: true, relax_column_count: true, trim: true }) as string[][];
    }
  } catch { throw new AppError(400, 'Could not read the file. Make sure it is a valid CSV or XLSX with a header row.', 'BAD_FILE'); }
  if (table.length < 2) throw new AppError(400, 'The file needs a header row and at least one data row', 'BAD_FILE');
  if (table.length - 1 > maxRows) throw new AppError(400, `File has too many rows (max ${maxRows.toLocaleString()})`, 'TOO_LARGE');
  const seen = new Map<string, number>();
  const headers = table[0].map((h, i) => {
    const base = (h || `Column ${i + 1}`).trim();
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
  const rows = table.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').toString().trim()])));
  return { headers, rows };
}
