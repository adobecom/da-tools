import { useEffect, useState } from 'react';
import { runBatch, DEFAULT_CONCURRENCY } from '../lib/concurrency';
import { reviewDocument, type ContentReview, type ProposedDocument } from '../lib/contentReview';

interface ReviewState {
  documents: ProposedDocument[];
  revision: number;
  reviews: Record<string, ContentReview>;
}

export function useContentReview(documents: ProposedDocument[], enabled: boolean) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<ReviewState>({ documents, revision, reviews: {} });

  useEffect(() => {
    if (!enabled || documents.length === 0) return;
    const controller = new AbortController();
    const pathCounts = new Map<string, number>();
    documents.forEach(({ path }) => pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1));
    const reviews = Object.fromEntries(documents.map(({ id }) => [id, { status: 'checking' } as const]));
    setState({ documents, revision, reviews });
    void runBatch(documents, async (document) => {
      if (controller.signal.aborted) return;
      let review: ContentReview;
      try {
        if ((pathCounts.get(document.path) ?? 0) > 1) {
          throw new Error(`Multiple selected rows target ${document.path}. Choose unique document names before generating.`);
        }
        review = await reviewDocument(document, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        review = { status: 'error', error: err instanceof Error ? err.message : String(err) };
      }
      if (controller.signal.aborted) return;
      setState((previous) => previous.documents === documents && previous.revision === revision
        ? { ...previous, reviews: { ...previous.reviews, [document.id]: review } }
        : previous);
    }, DEFAULT_CONCURRENCY);
    return () => controller.abort();
  }, [documents, enabled, revision]);

  const reviews = state.documents === documents && state.revision === revision ? state.reviews : {};
  const ready = documents.length > 0 && documents.every(({ id }) => reviews[id]?.status === 'ready');
  return { reviews, ready, refresh: () => setRevision((previous) => previous + 1) };
}
