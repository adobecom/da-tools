import { Fragment, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { RowResult, RowStage } from '../types';
import { useDaDocumentActions, type BulkProgressOp, type PublishQaConfig } from '../hooks/useDaDocumentActions';
import type { ContentReview } from '../lib/contentReview';
import ConfirmModal from './ConfirmModal';
import ContentDiffPanel from './ContentDiffPanel';
import {
  GeneratePill,
  PreviewPill,
  PublishPill,
  UnpublishPill,
  QaIssueBadge,
  ExternalLinkIcon,
  ExistenceBadge,
  ExistenceOutcomeBadge,
  type ExistenceCheck,
} from './StatusPills';

interface PreviewRow {
  id: string;
  path: string;
}

interface Props {
  canGenerate: boolean;
  generating: boolean;
  selectedCount: number;
  generationCount: number;
  onlyChanges: boolean;
  onOnlyChangesChange: (enabled: boolean) => void;
  previewRows: PreviewRow[];
  reviews: Record<string, ContentReview>;
  reviewAvailable: boolean;
  onRefreshReviews: () => void;
  onGenerate: () => void;
  onReset: () => void;
  results: RowResult[];
  setResults: Dispatch<SetStateAction<RowResult[]>>;
}

// Bulk operations other than generation (which App drives via the `generating` prop).
type BulkOp = 'idle' | 'previewing' | 'publishing' | 'unpublishing' | 'deleting';

type UrlExportKind = 'document' | 'preview' | 'live';

// Stages at which the source document exists in DA — used to decide which rows contribute a
// document link to the URL export.
const DOC_EXISTS_STAGES: ReadonlySet<RowStage> = new Set<RowStage>([
  'generated', 'skipped', 'previewing', 'previewed', 'publishing', 'published', 'unpublishing', 'unpublished',
]);

// Stages whose document has been written to DA and can therefore be deleted.
const DELETABLE_STAGES: RowStage[] = [
  'generated', 'qa-fail', 'previewing', 'previewed', 'publishing',
  'published', 'unpublishing', 'unpublished',
];

export default function GeneratePanel({
  canGenerate,
  generating,
  selectedCount,
  generationCount,
  onlyChanges,
  onOnlyChangesChange,
  previewRows,
  reviews,
  reviewAvailable,
  onRefreshReviews,
  onGenerate,
  onReset,
  results,
  setResults,
}: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedReviews, setExpandedReviews] = useState<Set<string>>(new Set());
  // Which result rows are checked. Selection drives every bulk op (preview/publish/unpublish/delete);
  // it PERSISTS across ops so the author can chain preview → publish → … on the same set (mirrors
  // da-document-manager). Keyed by row `id` (results are keyed by id, not path).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOp, setBulkOp] = useState<BulkOp>('idle');
  const [bulkTotal, setBulkTotal] = useState(0);
  const bulkTargets = useRef<Set<string>>(new Set());
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [bulkProgress, setBulkProgress] = useState<{ op: BulkProgressOp; done: number; total: number } | null>(null);

  // Publish-QA is fixed off for now — the Off/Sample/All selector was hidden for the demo. To bring it
  // back, restore the `publishQaMode` useState + the QA <select> in the toolbar (see git history).
  const publishQaMode: PublishQaConfig = { mode: 'off' };

  const actions = useDaDocumentActions<RowResult>(setResults, {
    afterDelete: () => undefined,
    onBulkProgress: (op, done, total) => setBulkProgress({ op, done, total }),
    publishQaConfig: publishQaMode,
  });

  // Before generation we show a muted preview of the rows that will be generated (their resolved
  // output paths); once generation starts, `results` drives the same table with live pills.
  const preview = results.length === 0;
  const showTable = results.length > 0 || previewRows.length > 0;

  const existenceStatus: Record<string, ExistenceCheck> = {};
  for (const { id, path } of previewRows) {
    const review = reviews[id];
    if (review) {
      existenceStatus[path] = review.status === 'ready'
        ? review.currentHtml === null ? 'not-found' : 'exists'
        : review.status === 'error' ? 'error' : 'checking';
    }
  }

  // Keep the selection valid as rows come and go: prune ids that no longer exist (e.g. after a bulk
  // delete removes rows from `results`) so the count + select-all stay correct while surviving boxes
  // stay checked. Never clears a still-present selection.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(results.filter((r) => r.stage !== 'skipped').map((r) => r.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [results]);

  // Close the export dropdown on an outside click.
  useEffect(() => {
    if (!showExportMenu) return;
    const handler = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showExportMenu]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectableRows = results.filter((r) => r.stage !== 'skipped');
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => selected.has(r.id));

  function toggleSelectAll() {
    setSelected(allSelected ? new Set() : new Set(selectableRows.map((r) => r.id)));
  }

  const unchangedCount = previewRows.filter(({ id }) => {
    const review = reviews[id];
    return review?.status === 'ready' && review.comparison.status === 'unchanged';
  }).length;
  const existingCount = previewRows.filter(({ id, path }) => {
    const review = reviews[id];
    return existenceStatus[path] === 'exists'
      && (!onlyChanges || (review?.status === 'ready' && review.comparison.status !== 'unchanged'));
  }).length;
  const running = generating || bulkOp !== 'idle';

  const comparisonFailed = previewRows.some(({ id }) => reviews[id]?.status === 'error');
  const reviewing = reviewAvailable && previewRows.some(({ id }) =>
    !reviews[id] || reviews[id].status === 'checking',
  );

  // Stage tallies for the summary line only (button eligibility is selection-driven, below).
  const counts = {
    generated: results.filter((r) =>
      ['generated', 'previewing', 'previewed', 'publishing', 'published'].includes(r.stage),
    ).length,
    previewed: results.filter((r) => ['previewed', 'publishing', 'published'].includes(r.stage)).length,
    published: results.filter((r) => r.stage === 'published').length,
    error: results.filter((r) => r.stage === 'error').length,
    skipped: results.filter((r) => r.stage === 'skipped').length,
  };

  // Each bulk op acts on the CHECKED rows that are valid for that op's stage (selection ∩ eligible
  // stage). A button is enabled only when its target set is non-empty.
  const previewTargets = results.filter((r) => selected.has(r.id) && r.stage === 'generated');
  const publishTargets = results.filter((r) => selected.has(r.id) && r.stage === 'previewed');
  const unpublishTargets = results.filter((r) => selected.has(r.id) && r.stage === 'published');
  const deleteTargets = results.filter((r) => selected.has(r.id) && DELETABLE_STAGES.includes(r.stage));

  // How many of the current bulk op's targets have reached a terminal state — drives the "X / N"
  // progress label inside the active button. Deleted rows are removed from `results`, so delete
  // counts what's left.
  function bulkDone(): number {
    const ids = bulkTargets.current;
    switch (bulkOp) {
      case 'previewing':
        return results.filter((r) => ids.has(r.id) && (r.stage === 'previewed' || r.stage === 'error')).length;
      case 'publishing':
        return results.filter((r) => ids.has(r.id) && (r.stage === 'published' || r.stage === 'error')).length;
      case 'unpublishing':
        return results.filter((r) => ids.has(r.id) && (r.stage === 'unpublished' || r.stage === 'error')).length;
      case 'deleting':
        return bulkTotal - results.filter((r) => ids.has(r.id)).length;
      default:
        return 0;
    }
  }

  async function runBulk(
    op: Exclude<BulkOp, 'idle'>,
    targets: RowResult[],
    fn: (rows: RowResult[]) => Promise<void>,
  ) {
    bulkTargets.current = new Set(targets.map((t) => t.id));
    setBulkTotal(targets.length);
    setBulkProgress(null);
    setBulkOp(op);
    await fn(targets);
    setBulkOp('idle');
    setBulkProgress(null);
    // Selection is intentionally NOT cleared — boxes stay checked so the author can chain the next op.
  }

  const handlePreview = () => runBulk('previewing', previewTargets, actions.previewBulk);
  const handlePublish = () => runBulk('publishing', publishTargets, actions.publishBulk);
  const handleUnpublish = () => runBulk('unpublishing', unpublishTargets, actions.unpublishBulk);
  const handleBulkDelete = () => {
    setDeleteModalOpen(false);
    return runBulk('deleting', deleteTargets, actions.deleteBulk);
  };

  function handleReset() {
    setResetModalOpen(false);
    onReset();
    setSelected(new Set());
    setExpandedReviews(new Set());
    setBulkOp('idle');
    setBulkProgress(null);
  }

  function collectUrls(kind: UrlExportKind): string[] {
    switch (kind) {
      case 'document':
        return results
          .filter((r) => r.editUrl || DOC_EXISTS_STAGES.has(r.stage))
          .map((r) => r.editUrl ?? `https://da.live/edit#${r.path}`);
      case 'preview':
        return results.filter((r) => r.previewUrl).map((r) => r.previewUrl!);
      case 'live':
        return results.filter((r) => r.liveUrl).map((r) => r.liveUrl!);
    }
  }

  function handleExportUrls(kind: UrlExportKind) {
    setShowExportMenu(false);
    const urls = collectUrls(kind);
    if (urls.length === 0) return; // options with 0 are disabled; this is a guard
    const label = { document: 'document', preview: 'preview', live: 'published-aem' }[kind];
    const date = new Date().toISOString().slice(0, 10);
    const blob = new Blob([`${urls.join('\n')}\n`], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label}-urls-${date}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Shared classes for the colored bulk-action buttons. `cursor-pointer` so they read as clickable;
  // disabled while any op runs OR when nothing eligible is selected.
  const btnBase =
    'rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40';

  // Bulk-op "X / N": preview/publish/unpublish are jobs (driven by the job's own reported progress);
  // delete is still a per-row fan-out (bulkProgress stays null → derive from row stages via bulkDone).
  const progressText = bulkProgress ? `${bulkProgress.done} / ${bulkProgress.total}` : `${bulkDone()} / ${bulkTotal}`;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {results.length > 0 && !running && (
          <button
            type="button"
            onClick={() => setResetModalOpen(true)}
            className="cursor-pointer rounded-lg border border-gray-200 bg-gray-100 px-5 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-200"
          >
            Reset results
          </button>
        )}

        <button
          type="button"
          onClick={onGenerate}
          disabled={!canGenerate || running}
          className="w-max cursor-pointer rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {generating
            ? `Generating… ${counts.generated + counts.error} / ${results.length - counts.skipped}`
            : `Generate ${generationCount} ${generationCount === 1 ? 'row' : 'rows'}`}
        </button>

        {preview && (
          <>
            <button
              type="button"
              onClick={onRefreshReviews}
              disabled={running || !reviewAvailable}
              className="cursor-pointer rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Refresh comparison
            </button>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                aria-label="Generate only new or changed documents"
                checked={onlyChanges}
                onChange={(event) => onOnlyChangesChange(event.target.checked)}
                disabled={running}
                className="cursor-pointer"
              />
              Generate only new or changed documents
            </label>
          </>
        )}

        {results.length > 0 && (
          <>
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <span className="font-medium">{selected.size} selected</span>
              {selected.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelected(new Set())}
                  className="cursor-pointer text-xs text-gray-500 underline hover:text-gray-700"
                >
                  Clear
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handlePreview}
              disabled={running || previewTargets.length === 0}
              className={`${btnBase} bg-indigo-600 hover:bg-indigo-700`}
            >
              {bulkOp === 'previewing'
                ? `Previewing… ${progressText}`
                : `Preview ${previewTargets.length} document${previewTargets.length === 1 ? '' : 's'}`}
            </button>

            <button
              type="button"
              onClick={handlePublish}
              disabled={running || publishTargets.length === 0}
              className={`${btnBase} bg-green-600 hover:bg-green-700`}
            >
              {bulkOp === 'publishing'
                ? `Publishing… ${progressText}`
                : `Publish ${publishTargets.length} document${publishTargets.length === 1 ? '' : 's'}`}
            </button>

            <button
              type="button"
              onClick={handleUnpublish}
              disabled={running || unpublishTargets.length === 0}
              className={`${btnBase} bg-red-600 hover:bg-red-700`}
            >
              {bulkOp === 'unpublishing'
                ? `Unpublishing… ${progressText}`
                : `Unpublish ${unpublishTargets.length} document${unpublishTargets.length === 1 ? '' : 's'}`}
            </button>

            <button
              type="button"
              onClick={() => setDeleteModalOpen(true)}
              disabled={running || deleteTargets.length === 0}
              className={`${btnBase} bg-red-700 hover:bg-red-800`}
            >
              {bulkOp === 'deleting'
                ? `Deleting… ${progressText}`
                : `Delete ${deleteTargets.length} document${deleteTargets.length === 1 ? '' : 's'}`}
            </button>
          </>
        )}

        {results.length > 0 && (
          <div className="ml-auto flex items-center gap-3">
            {!running && (
              <p className="text-sm text-gray-500">
                {counts.generated > 0 && <span className="font-medium text-green-600">{counts.generated} generated </span>}
                {counts.previewed > 0 && <span className="font-medium text-indigo-600">{counts.previewed} previewed </span>}
                {counts.published > 0 && <span className="font-medium text-green-700">{counts.published} published </span>}
                {counts.error > 0 && <span className="font-medium text-red-600">{counts.error} error </span>}
                {counts.skipped > 0 && <span className="font-medium text-gray-600">{counts.skipped} unchanged skipped</span>}
              </p>
            )}
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setShowExportMenu((p) => !p)}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
              >
                Export URLs
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-gray-400">
                  <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
                </svg>
              </button>
              {showExportMenu && (() => {
                const opts: { kind: UrlExportKind; label: string }[] = [
                  { kind: 'document', label: 'Document links' },
                  { kind: 'preview', label: 'Preview links (.aem.page)' },
                  { kind: 'live', label: 'Published (.aem.live)' },
                ];
                return (
                  <div className="absolute right-0 z-10 mt-1 w-60 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                    {opts.map(({ kind, label }, i) => {
                      const count = collectUrls(kind).length;
                      return (
                        <Fragment key={kind}>
                          {i > 0 && <div className="border-t border-gray-100" />}
                          <button
                            type="button"
                            disabled={count === 0}
                            onClick={() => handleExportUrls(kind)}
                            className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-white"
                          >
                            <span>{label}</span>
                            <span className="text-gray-400">{count}</span>
                          </button>
                        </Fragment>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      {preview && previewRows.length > 0 && (
        <p className="text-sm text-gray-500">
          Review changes for {selectedCount} selected document{selectedCount === 1 ? '' : 's'} before generating.
          {existingCount > 0 && (
            <span className="ml-1 font-medium text-amber-600">
              · {existingCount} already exist{existingCount === 1 ? 's' : ''} and will be updated.
            </span>
          )}
          {onlyChanges && unchangedCount > 0 && (
            <span className="ml-1 font-medium text-gray-600">
              · {unchangedCount} unchanged will be skipped.
            </span>
          )}
        </p>
      )}

      {preview && onlyChanges && previewRows.length > 0 && unchangedCount === previewRows.length && (
        <p role="status" className="text-sm text-gray-600">All selected documents are unchanged. Nothing to generate.</p>
      )}
      {preview && reviewing && <p role="status" className="text-sm text-gray-500">Comparing current DA content...</p>}
      {preview && !reviewAvailable && previewRows.length > 0 && (
        <p className="text-sm text-gray-500">Complete the template and output settings to compare content.</p>
      )}
      {preview && comparisonFailed && (
        <p role="alert" className="text-sm text-red-700">
          Some documents could not be compared. Resolve the errors and refresh comparison before generating.
        </p>
      )}
      {!preview && !running && (
        <p className="text-sm text-gray-500">Reset results to prepare and review another generation.</p>
      )}

      {showTable && (
        <div className="overflow-auto rounded-lg border border-gray-200">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600">
              <tr>
                <th className="w-10 px-3 py-2 font-medium">
                  {!preview && (
                    <input
                      type="checkbox"
                      checked={allSelected}
                      disabled={selectableRows.length === 0}
                      onChange={toggleSelectAll}
                      aria-label="Select all rows"
                      className="cursor-pointer"
                    />
                  )}
                </th>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Output path</th>
                <th className="px-3 py-2 font-medium">Content review</th>
                <th className="px-3 py-2 font-medium">Doc</th>
                <th className="px-3 py-2 font-medium">Preview</th>
                <th className="px-3 py-2 font-medium">Publish</th>
                <th className="px-3 py-2 font-medium">Unpublish</th>
                <th className="px-3 py-2 font-medium">QA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {preview
                ? previewRows.map((pr, i) => {
                    const review = reviews[pr.id];
                    return (
                      <Fragment key={pr.id}>
                        <tr>
                          <td className="px-3 py-1.5" />
                          <td className="px-3 py-1.5 text-xs tabular-nums text-gray-500">{i + 1}</td>
                          <td className="px-3 py-1.5 font-mono text-xs">
                            <span className="inline-flex items-center gap-2">
                              {existenceStatus[pr.path] === 'exists' ? (
                                <a
                                  href={`https://da.live/edit#${pr.path}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-amber-600 hover:underline"
                                >
                                  {pr.path}
                                  <ExternalLinkIcon />
                                </a>
                              ) : (
                                <span className="text-gray-700">{pr.path}</span>
                              )}
                              <ExistenceBadge status={onlyChanges && review?.status === 'ready'
                                && review.comparison.status === 'unchanged' ? undefined : existenceStatus[pr.path]} />
                            </span>
                          </td>
                          <td className="px-3 py-1.5">
                            <ContentReviewCell
                              review={review}
                              available={reviewAvailable}
                              expanded={expandedReviews.has(pr.id)}
                              onToggle={() => setExpandedReviews((previous) => {
                                const next = new Set(previous);
                                if (next.has(pr.id)) next.delete(pr.id);
                                else next.add(pr.id);
                                return next;
                              })}
                            />
                          </td>
                          <td className="px-3 py-1.5 text-xs text-gray-300">—</td>
                          <td className="px-3 py-1.5 text-xs text-gray-300">—</td>
                          <td className="px-3 py-1.5 text-xs text-gray-300">—</td>
                          <td className="px-3 py-1.5 text-xs text-gray-300">—</td>
                          <td className="px-3 py-1.5 text-xs text-gray-300">—</td>
                        </tr>
                        {review?.status === 'ready' && expandedReviews.has(pr.id) && (
                          <tr className="bg-gray-50">
                            <td colSpan={9}><ContentDiffPanel comparison={review.comparison} /></td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                : results.map((r, i) => (
                    <Fragment key={r.id}>
                      <tr className={selected.has(r.id) ? 'bg-blue-50/50' : undefined}>
                        <td className="px-3 py-1.5">
                          <input
                            type="checkbox"
                            checked={selected.has(r.id)}
                            disabled={r.stage === 'skipped'}
                            onChange={() => toggleSelect(r.id)}
                            aria-label={`Select ${r.path}`}
                            className="cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-xs tabular-nums text-gray-500">{i + 1}</td>
                        <td className="px-3 py-1.5 font-mono text-xs text-gray-700">
                          <span className="inline-flex items-center gap-2">
                            {r.editUrl ? (
                              <a
                                href={r.editUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                              >
                                {r.path}
                                <ExternalLinkIcon />
                              </a>
                            ) : (
                              r.path
                            )}
                            {r.stage === 'skipped' ? (
                              <span className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-sans text-[10px] font-medium text-gray-600">Unchanged</span>
                            ) : (
                              <ExistenceOutcomeBadge status={r.existedBeforeGeneration ? 'exists' : 'not-found'} />
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-xs text-gray-400">-</td>
                        <td className="px-3 py-1.5">
                          <GeneratePill result={r} onGenerate={() => {}} onDelete={() => actions.deleteRow(r)} />
                        </td>
                        <td className="px-3 py-1.5">
                          <PreviewPill result={r} onPreview={() => actions.previewRow(r)} />
                        </td>
                        <td className="px-3 py-1.5">
                          <PublishPill result={r} onPublish={() => actions.publishRow(r)} />
                        </td>
                        <td className="px-3 py-1.5">
                          <UnpublishPill result={r} onUnpublish={() => actions.unpublishRow(r)} />
                        </td>
                        <td className="px-3 py-1.5">
                          <QaIssueBadge qa={r.qa} expanded={expanded.has(r.id)} onToggle={() => toggle(r.id)} />
                        </td>
                      </tr>
                      {expanded.has(r.id) && r.qa && (
                        <tr className="bg-gray-50">
                          <td colSpan={9} className="px-3 py-2">
                            <ul className="flex flex-col gap-1 text-xs">
                              {r.qa.checks.map((c) => (
                                <li key={c.id} className={c.pass ? 'text-green-700' : 'text-amber-700'}>
                                  {c.pass ? '✓' : '⚠'} <span className="font-medium">{c.label}:</span> {c.description}
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
            </tbody>
          </table>
        </div>
      )}

      {resetModalOpen && (
        <ConfirmModal
          title="Reset results?"
          confirmLabel="Reset"
          confirmClassName="cursor-pointer rounded-xl bg-gray-800 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-900"
          onCancel={() => setResetModalOpen(false)}
          onConfirm={handleReset}
        >
          <p className="max-w-md text-sm text-gray-500">
            This clears all {results.length} result{results.length === 1 ? '' : 's'} from this view. Documents
            already written to DA are not deleted — use Delete to remove them first.
          </p>
        </ConfirmModal>
      )}

      {deleteModalOpen && (
        <ConfirmModal
          title={`Delete ${deleteTargets.length} document${deleteTargets.length === 1 ? '' : 's'}?`}
          confirmLabel="Delete"
          onCancel={() => setDeleteModalOpen(false)}
          onConfirm={handleBulkDelete}
        >
          <p className="text-sm text-gray-500">This permanently deletes the following documents from DA:</p>
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-lg border border-gray-100 p-3 font-mono text-xs text-gray-700">
            {deleteTargets.map((r) => (
              <li key={r.id} className="whitespace-nowrap">{r.path}</li>
            ))}
          </ul>
        </ConfirmModal>
      )}
    </section>
  );
}

function ContentReviewCell({
  review, available, expanded, onToggle,
}: {
  review: ContentReview | undefined;
  available: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (!review || review.status === 'checking') {
    return <span className="text-xs text-gray-500">{available ? 'Comparing...' : 'Not ready'}</span>;
  }
  if (review.status === 'error') {
    return (
      <div className="flex max-w-sm flex-col gap-1 text-xs text-red-700">
        <span className="font-medium">Comparison failed</span>
        <span>{review.error}</span>
      </div>
    );
  }
  const { status } = review.comparison;
  const color = status === 'changed' ? 'bg-amber-100 text-amber-800'
    : status === 'new' ? 'bg-blue-100 text-blue-800' : 'bg-green-100 text-green-800';
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className={`rounded px-2 py-0.5 text-xs font-medium ${color}`}>
        {{ new: 'New', changed: 'Changed', unchanged: 'Unchanged' }[status]}
      </span>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="cursor-pointer text-xs font-medium text-blue-600 hover:underline"
      >
        {expanded ? 'Hide diff' : 'View diff'}
      </button>
    </div>
  );
}
