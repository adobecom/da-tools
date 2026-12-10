import { useMemo } from 'react';
import { contentDiffRows, type ContentComparison } from '../lib/contentDiff';

export default function ContentDiffPanel({ comparison }: { comparison: ContentComparison }) {
  const { rows, highlightsOmitted } = useMemo(() => contentDiffRows(comparison), [comparison]);
  return (
    <section aria-label="Content diff" className="flex flex-col gap-3 p-3">
      <p className="text-xs text-gray-600">
        Comparing current DA source, not the published page. Formatting noise and generated timestamps
        are excluded from content changes.
        {comparison.status === 'new' && ' No existing DA document: all proposed content is new.'}
        {comparison.status === 'unchanged' && ' No content changes.'}
      </p>
      {highlightsOmitted && (
        <p role="status" className="text-xs text-amber-700">
          This diff is too large for inline highlights. Full normalized documents are shown below.
        </p>
      )}
      <div className="max-h-96 overflow-auto rounded border border-gray-200 bg-white">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="sticky top-0 bg-gray-100">
            <tr>
              <th className="w-1/2 px-3 py-2 font-semibold">Current DA content</th>
              <th className="w-1/2 px-3 py-2 font-semibold">Proposed content</th>
            </tr>
          </thead>
          <tbody>
            {highlightsOmitted ? (
              <tr>
                <td className="align-top"><pre className="whitespace-pre-wrap break-words p-3">{comparison.before?.lines.join('\n') ?? 'No existing document'}</pre></td>
                <td className="align-top"><pre className="whitespace-pre-wrap break-words p-3">{comparison.after.lines.join('\n')}</pre></td>
              </tr>
            ) : rows.map((row, index) => (
              <tr key={index}>
                <td className={`align-top ${row.beforeChanged ? 'bg-red-100 text-red-900' : 'text-gray-600'}`}>
                  <pre className="min-h-4 whitespace-pre-wrap break-words px-3">{row.beforeChanged ? '- ' : '  '}{row.before}</pre>
                </td>
                <td className={`align-top ${row.afterChanged ? 'bg-green-100 text-green-900' : 'text-gray-600'}`}>
                  <pre className="min-h-4 whitespace-pre-wrap break-words px-3">{row.afterChanged ? '+ ' : '  '}{row.after}</pre>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-auto">
        <table className="w-full table-fixed text-left text-xs text-gray-600">
          <caption className="mb-2 text-left font-medium">Generated timestamps (excluded from content changes)</caption>
          <thead>
            <tr><th className="py-1">Field</th><th className="py-1">Current</th><th className="py-1">Proposed</th></tr>
          </thead>
          <tbody>
            {['generated-batch', 'last-updated'].map((key) => (
              <tr key={key}>
                <th className="py-1 font-normal">{key}</th>
                <td className="break-all py-1 font-mono">{comparison.before?.generatedMetadata[key] ?? '-'}</td>
                <td className="break-all py-1 font-mono">{comparison.after.generatedMetadata[key] ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
