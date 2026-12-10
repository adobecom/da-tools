import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CsvRow, OutputState, RowResult, TemplateState } from './types';
import { cat, validateTemplate, getToken } from './api/daApi';
import { runBatch, GENERATE_CONCURRENCY } from './lib/concurrency';
import { buildBakedDoc, resolveOutputPath } from './lib/buildDoc';
import { writeReviewedDocument, type ReadyContentReview } from './lib/contentReview';
import { useContentReview } from './hooks/useContentReview';
import { useGeneratorPreferences } from './hooks/useGeneratorPreferences';
import { useBeforeUnload } from './hooks/useBeforeUnload';
import TemplatePanel from './components/TemplatePanel';
import DataUpload from './components/DataUpload';
import OutputPanel from './components/OutputPanel';
import GeneratePanel from './components/GeneratePanel';

export default function App() {
  const { preferences, updatePreferences, storageError } = useGeneratorPreferences();
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [template, setTemplate] = useState<TemplateState>({
    path: preferences.templatePath, html: null, validation: null, error: null, loading: false,
  });
  const [output, setOutput] = useState<OutputState>({
    outputDir: preferences.outputDir, slugColumn: preferences.slugColumn,
  });
  const [outputDirValid, setOutputDirValid] = useState(false);
  const [results, setResults] = useState<RowResult[]>([]);
  const [generating, setGenerating] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [proposalRevision, setProposalRevision] = useState(0);

  // Warn before leaving the page once data has been uploaded, so an author doesn't lose
  // uploaded rows or generated results by closing/reloading (mirrors pdp-document-generator).
  useBeforeUnload(rows.length > 0);

  const columns = useMemo(
    () => (rows.length ? Object.keys(rows[0]).filter((k) => k !== '_id') : []),
    [rows],
  );
  const selectedRows = useMemo(() => rows.filter((r) => selectedIds.has(r._id)), [rows, selectedIds]);

  useEffect(() => {
    updatePreferences({
      templatePath: template.path,
      outputDir: output.outputDir,
      slugColumn: output.slugColumn,
    });
  }, [template.path, output.outputDir, output.slugColumn, updatePreferences]);

  const handleDataLoaded = useCallback((data: CsvRow[], name: string) => {
    setRows(data);
    setFileName(name);
  }, []);
  const handleSourceChange = useCallback((source: 'file' | 'url') => {
    updatePreferences({ source });
  }, [updatePreferences]);
  const handleUrlLoaded = useCallback((jsonUrl: string) => {
    updatePreferences({ source: 'url', jsonUrl });
  }, [updatePreferences]);

  // Live-validate the template whenever its path changes (debounced) — replaces the Validate
  // button. Fires on mount for the default path. The `cancelled` guard drops stale responses.
  useEffect(() => {
    const path = template.path.trim();
    if (!path) {
      setTemplate((t) => ({ ...t, html: null, validation: null, error: null, loading: false }));
      return;
    }
    let cancelled = false;
    setTemplate((t) => ({ ...t, loading: true, error: null }));
    const timer = setTimeout(async () => {
      try {
        const html = await cat(path);
        if (cancelled) return;
        setTemplate((t) => ({ ...t, html, loadedPath: path, validation: validateTemplate(html), loading: false }));
      } catch (err) {
        if (cancelled) return;
        setTemplate((t) => ({
          ...t, html: null, validation: null, loading: false,
          error: friendlyTemplateError(err),
        }));
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.path]);

  const outputValid = !!output.outputDir && outputDirValid && columns.includes(output.slugColumn)
    && selectedRows.every((row) => !!row[output.slugColumn]?.trim());
  const proposedDocuments = useMemo(() => {
    const html = template.html;
    if (!html || template.loadedPath !== template.path.trim()
      || template.loading || template.error || !outputValid) return [];
    const generatedBatch = new Date().toISOString();
    return selectedRows.map((row) => ({
      id: row._id,
      path: resolveOutputPath(row, output),
      html: buildBakedDoc(html, row, { generatedBatch }),
    }));
  }, [template.path, template.loadedPath, template.html, template.loading, template.error, selectedRows, output.outputDir, output.slugColumn, outputValid, proposalRevision]);
  const contentReview = useContentReview(proposedDocuments, results.length === 0 && !generating);
  const reviewedDocuments = proposedDocuments.map(({ id }) => contentReview.reviews[id])
    .filter((review): review is ReadyContentReview => review?.status === 'ready');
  const generationTargets = onlyChanges
    ? reviewedDocuments.filter((review) => review.comparison.status !== 'unchanged')
    : reviewedDocuments;
  const canGenerate = contentReview.ready && generationTargets.length > 0 && results.length === 0 && !generating;

  // Rows that will be generated + their resolved output paths — previewed in the Generate panel
  // before the author clicks Generate.
  const previewRows = useMemo(
    () => selectedRows.map((r) => ({ id: r._id, path: resolveOutputPath(r, output) })),
    [selectedRows, output],
  );

  async function handleGenerate() {
    if (!canGenerate) return;
    setResults(reviewedDocuments.map(({ document, currentHtml, comparison }): RowResult => {
      const skipped = onlyChanges && comparison.status === 'unchanged';
      return {
        id: document.id,
        path: document.path,
        stage: skipped ? 'skipped' : 'pending',
        existedBeforeGeneration: currentHtml !== null,
        editUrl: skipped ? `https://da.live/edit#${document.path}` : undefined,
      };
    }));
    setGenerating(true);
    const patch = (id: string, changes: Partial<RowResult>) =>
      setResults((prev) => prev.map((r) => (r.id === id ? { ...r, ...changes } : r)));

    await runBatch(generationTargets, async (review) => {
      const { id } = review.document;
      patch(id, { stage: 'generating' });
      try {
        const { response, qa } = await writeReviewedDocument(review);
        patch(id, { stage: 'generated', editUrl: response.source?.editUrl, qa });
      } catch (err) {
        patch(id, { stage: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    }, GENERATE_CONCURRENCY);

    setGenerating(false);
  }

  const noToken = !getToken();

  return (
    <div className="mx-auto max-w-5xl px-6 py-8 font-sans text-gray-900">
      <header className="mb-6">
        <h1 className="text-2xl font-bold">DA Document Generator</h1>
        <p className="mt-1 text-sm text-gray-600">
          Populate the <code className="rounded bg-gray-100 px-1">{'{{placeholder}}'}</code> values of a DA template document with custom data from a spreadsheet or JSON and generate a document for each item / row.
        </p>
        {noToken && (
          <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            No DA token — open this tool from da.live, or set <code>VITE_DA_TOKEN</code> for local dev.
          </p>
        )}
        <p className="mt-2 text-xs text-gray-500">
          Input settings are remembered in this browser. The last JSON URL reloads automatically;
          local files must be selected again. Imported data and DA tokens are not saved.
        </p>
        {storageError && (
          <p role="alert" className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {storageError}
          </p>
        )}
      </header>

      <Step n={1} title="Add Template">
        <TemplatePanel
          columns={columns}
          template={template}
          onTemplatePathChange={(p) => setTemplate((t) => ({ ...t, path: p }))}
        />
      </Step>

      <Step n={2} title="Add Data">
        <DataUpload
          rows={rows}
          fileName={fileName}
          placeholders={template.validation?.placeholders ?? []}
          selectedIds={selectedIds}
          initialSource={preferences.source}
          initialUrl={preferences.jsonUrl}
          onSourceChange={handleSourceChange}
          onUrlLoaded={handleUrlLoaded}
          onLoaded={handleDataLoaded}
          onSelectionChange={setSelectedIds}
        />
      </Step>

      {rows.length > 0 && (
        <Step n={3} title="Add Output Directory">
          <OutputPanel
            columns={columns}
            rows={rows}
            selectedRows={selectedRows}
            output={output}
            setOutput={setOutput}
            onDirValidChange={setOutputDirValid}
          />
        </Step>
      )}

      {rows.length > 0 && (
        <Step n={4} title="Generate documents">
          <GeneratePanel
            canGenerate={canGenerate}
            generating={generating}
            selectedCount={selectedRows.length}
            generationCount={onlyChanges ? generationTargets.length : selectedRows.length}
            onlyChanges={onlyChanges}
            onOnlyChangesChange={setOnlyChanges}
            previewRows={previewRows}
            reviews={contentReview.reviews}
            reviewAvailable={proposedDocuments.length > 0}
            onRefreshReviews={contentReview.refresh}
            onGenerate={handleGenerate}
            onReset={() => {
              setResults([]);
              setProposalRevision((previous) => previous + 1);
            }}
            results={results}
            setResults={setResults}
          />
        </Step>
      )}
    </div>
  );
}

/**
 * Map a template-fetch failure to "<code>: <friendly message>" (code kept so the panel can badge it).
 * Mirrors the PDP tool's TemplateOverridePanel error copy.
 */
function friendlyTemplateError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const m = raw.match(/^(\d{3}):\s*(.*)$/s);
  if (!m) return raw;
  const [, code, body] = m;
  if (code === '404') return '404: Template not found — check the path and confirm you have access.';
  if (code === '403') return "403: Access denied — confirm you're in the correct DA organization.";
  return `${code}: ${body || 'Unexpected error fetching the template.'}`;
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-5">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-gray-500">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gray-900 text-[11px] text-white">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}
