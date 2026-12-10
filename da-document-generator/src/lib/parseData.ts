import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { CsvRow } from '../types';

/** Coerce arbitrary parsed rows into CsvRow (string values, trimmed keys) + a synthetic _id. */
function withIds(rows: Record<string, unknown>[]): CsvRow[] {
  return rows.map((r, i) => {
    const out: CsvRow = { _id: String(i) };
    for (const [k, v] of Object.entries(r)) {
      const key = k.trim();
      if (key === '_id') continue;
      out[key] = v == null ? '' : String(v);
    }
    return out;
  });
}

/** Parse a JSON string: either an array of objects, or a DA sheet shape `{ data: [...] }`. */
export function parseJson(text: string): CsvRow[] {
  const parsed: unknown = JSON.parse(text);
  let rows: unknown;
  if (Array.isArray(parsed)) {
    rows = parsed;
  } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data)) {
    rows = (parsed as { data: unknown[] }).data;
  }
  if (!Array.isArray(rows)) {
    throw new Error('JSON must be an array of objects or a DA sheet ({ "data": [...] }).');
  }
  const objects: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('Each JSON row must be an object.');
    }
    objects.push(row);
  }
  return withIds(objects);
}

export async function loadDataUrl(value: string, signal?: AbortSignal): Promise<CsvRow[]> {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Enter a full HTTP or HTTPS JSON URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use an HTTP or HTTPS JSON URL without embedded credentials.');
  }

  let response: Response;
  try {
    response = await fetch(url.href, { cache: 'no-store', credentials: 'omit', signal });
  } catch {
    throw new Error('Could not fetch the JSON URL. Check your connection and that the URL allows cross-origin requests.');
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`${response.status}: Access denied. Use a publicly accessible JSON URL; DA credentials are not sent.`);
    }
    throw new Error(`${response.status}: Could not load JSON from this URL.`);
  }

  const rows = parseJson(await response.text());
  if (rows.length === 0) throw new Error('No rows found at this URL.');
  return rows;
}

function parseXlsx(buf: ArrayBuffer): CsvRow[] {
  const wb = XLSX.read(buf, { type: 'array' });
  const first = wb.SheetNames[0];
  const sheet = wb.Sheets[first];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
  return withIds(rows);
}

function parseCsv(file: File): Promise<CsvRow[]> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      complete: (res) => resolve(withIds(res.data)),
      error: (err: Error) => reject(err),
    });
  });
}

/** Parse a user-supplied data file by extension: .json, .xlsx/.xls, or CSV (default). */
export async function parseDataFile(file: File): Promise<CsvRow[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) return parseJson(await file.text());
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) return parseXlsx(await file.arrayBuffer());
  return parseCsv(file);
}
