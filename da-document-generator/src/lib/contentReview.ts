import { createDocVersion, postDoc, readDoc } from '../api/daApi';
import { runBakeQa } from './buildDoc';
import { compareContent, type ContentComparison } from './contentDiff';

export interface ProposedDocument {
  id: string;
  path: string;
  html: string;
}

export interface ReadyContentReview {
  status: 'ready';
  document: ProposedDocument;
  currentHtml: string | null;
  comparison: ContentComparison;
}

export type ContentReview =
  | { status: 'checking' }
  | { status: 'error'; error: string }
  | ReadyContentReview;

export async function reviewDocument(document: ProposedDocument, signal?: AbortSignal): Promise<ReadyContentReview> {
  const currentHtml = await readDoc(document.path, signal);
  return {
    status: 'ready',
    document,
    currentHtml,
    comparison: compareContent(currentHtml, document.html),
  };
}

export async function writeReviewedDocument(review: ReadyContentReview) {
  const { document, currentHtml } = review;
  async function assertCurrent() {
    if (await readDoc(document.path) !== currentHtml) {
      throw new Error('DA source changed since comparison. Nothing was overwritten. Reset results and review the current content before generating again.');
    }
  }
  await assertCurrent();
  const qa = runBakeQa(document.html);
  if (currentHtml !== null) {
    await createDocVersion(document.path, 'Pre-generation backup');
    await assertCurrent();
  }
  const response = await postDoc(document.path, document.html);
  return { response, qa };
}
