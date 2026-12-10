import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import type { CsvRow } from '../types';
import { loadDataUrl, parseDataFile } from '../lib/parseData';

interface Props {
  rows: CsvRow[];
  fileName: string;
  /** Placeholder tokens found in the validated template — used to flag columns that get dropped. */
  placeholders: string[];
  selectedIds: Set<string>;
  initialSource?: 'file' | 'url';
  initialUrl?: string;
  onSourceChange?: (source: 'file' | 'url') => void;
  onUrlLoaded?: (url: string) => void;
  onLoaded: (rows: CsvRow[], fileName: string) => void;
  onSelectionChange: (ids: Set<string>) => void;
}

export default function DataUpload({
  rows,
  fileName,
  placeholders,
  selectedIds,
  initialSource = 'file',
  initialUrl = '',
  onSourceChange,
  onUrlLoaded,
  onLoaded,
  onSelectionChange,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [source, setSource] = useState(initialSource);
  const [url, setUrl] = useState(initialUrl);
  const [initialRequest] = useState(() => initialSource === 'url' && initialUrl.trim() ? initialUrl : null);

  async function loadUrl(value: string, signal?: AbortSignal) {
    setParsing(true);
    setError(null);
    try {
      const parsed = await loadDataUrl(value, signal);
      if (signal?.aborted) return;
      onLoaded(parsed, value.trim());
      onSelectionChange(new Set(parsed.map((row) => row._id)));
      onUrlLoaded?.(value.trim());
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!signal?.aborted) setParsing(false);
    }
  }

  // Restore only the mount-time URL; subsequent edits still require Load JSON.
  useEffect(() => {
    if (!initialRequest) return;
    const controller = new AbortController();
    void loadUrl(initialRequest, controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRequest]);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setError(null);
    try {
      const parsed = await parseDataFile(file);
      if (parsed.length === 0) throw new Error('No rows found in the file.');
      onLoaded(parsed, file.name);
      onSelectionChange(new Set(parsed.map((r) => r._id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setParsing(false);
    }
  }

  async function handleUrl(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (parsing) return;
    await loadUrl(url);
  }

  const columns = rows.length ? Object.keys(rows[0]).filter((k) => k !== '_id') : [];
  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r._id));

  // Columns with no matching {{placeholder}} contribute no data to the generated docs — their
  // values are silently dropped. (Coverage / success now lives in the Add Template panel.)
  const placeholderSet = new Set(placeholders);
  const unmatched = columns.filter((c) => !placeholderSet.has(c));

  function toggleAll() {
    onSelectionChange(allSelected ? new Set() : new Set(rows.map((r) => r._id)));
  }
  function toggleOne(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectionChange(next);
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex gap-2" role="group" aria-label="Data source">
        {(['file', 'url'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={source === option}
            disabled={parsing}
            onClick={() => { setSource(option); onSourceChange?.(option); setError(null); }}
            className={`rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50 ${
              source === option ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-300 text-gray-700'
            }`}
          >
            {option === 'file' ? 'Upload file' : 'Use JSON URL'}
          </button>
        ))}
      </div>

      {source === 'file' ? (
        <label className="inline-flex w-max cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:border-gray-400">
          {parsing ? 'Parsing…' : rows.length ? 'Replace data file' : 'Choose data file (CSV / XLSX / JSON)'}
          <input
            type="file"
            accept=".csv,.tsv,.xlsx,.xls,.json"
            className="hidden"
            onChange={handleFile}
            disabled={parsing}
          />
        </label>
      ) : (
        <form onSubmit={handleUrl} className="flex flex-col gap-2">
          <label htmlFor="data-json-url" className="text-sm text-gray-700">JSON URL</label>
          <div className="flex gap-2">
            <input
              id="data-json-url"
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={parsing}
              placeholder="https://main--da-express-milo--adobecom.aem.page/drafts/templates/default/metadata.json"
              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={parsing || !url.trim()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {parsing ? 'Loading...' : 'Load JSON'}
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Load an array of objects or a DA sheet ({'{ "data": [...] }'}). The URL must allow
            cross-origin access without authentication. DA credentials are not sent.
          </p>
        </form>
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {rows.length > 0 && (
        <>
          <p className="text-sm text-gray-600">
            <span className="font-medium text-gray-900">{fileName}</span> — {rows.length} rows,{' '}
            {columns.length} columns · <span className="font-medium">{selectedIds.size} selected</span>
          </p>

          {/* Data-loss warning — columns in your file that have no placeholder to receive them. */}
          {placeholders.length > 0 && unmatched.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
              <p className="font-medium text-amber-800">
                {unmatched.length} {unmatched.length === 1 ? 'column has' : 'columns have'} no matching{' '}
                <code className="rounded bg-amber-100 px-1">{'{{placeholder}}'}</code> in the template, and will be ignored.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {unmatched.map((c) => (
                  <span
                    key={c}
                    className="rounded border border-amber-200 bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] text-amber-800"
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="max-h-96 overflow-auto rounded-lg border border-gray-200">
            <table className="min-w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-gray-600">
                <tr>
                  <th className="border-b border-gray-300 px-3 py-2">
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                  </th>
                  <th className="border-b border-gray-300 px-3 py-2 font-medium">#</th>
                  {columns.map((c) => (
                    <th key={c} className="whitespace-nowrap border-b border-gray-300 px-3 py-2 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r, i) => (
                  <tr key={r._id} className={selectedIds.has(r._id) ? 'bg-blue-50/40' : ''}>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(r._id)}
                        onChange={() => toggleOne(r._id)}
                      />
                    </td>
                    <td className="px-3 py-1.5 text-gray-500 tabular-nums">{i + 1}</td>
                    {columns.map((c) => (
                      <td key={c} className="px-3 py-1.5 text-gray-700">
                        {/* Per-cell horizontal scroll so long values are never truncated. */}
                        <div className="max-w-[220px] overflow-x-auto whitespace-nowrap" title={r[c]}>
                          {r[c]}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
