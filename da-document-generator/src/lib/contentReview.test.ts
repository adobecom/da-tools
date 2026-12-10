import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocVersion, postDoc, readDoc } from '../api/daApi';
import { buildBakedDoc } from './buildDoc';
import { reviewDocument, writeReviewedDocument } from './contentReview';

vi.mock('../api/daApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/daApi')>(),
  readDoc: vi.fn(),
  postDoc: vi.fn(),
  createDocVersion: vi.fn(),
}));

const currentHtml = '<main><p>Old content</p></main>';
const document = {
  id: '1',
  path: '/org/repo/drafts/test',
  html: buildBakedDoc('<main><p>{{title}}</p></main>', { title: 'Reviewed content' }, { generatedBatch: 'reviewed-batch' }),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readDoc).mockResolvedValue(currentHtml);
  vi.mocked(postDoc).mockResolvedValue({ source: { editUrl: 'https://da.live/edit#/org/repo/drafts/test' } });
  vi.mocked(createDocVersion).mockResolvedValue();
});

describe('review and generation', () => {
  it('reviews without any writes and later writes the exact reviewed HTML', async () => {
    const review = await reviewDocument(document);
    expect(postDoc).not.toHaveBeenCalled();
    expect(createDocVersion).not.toHaveBeenCalled();
    expect(review.comparison.status).toBe('changed');
    const result = await writeReviewedDocument(review);
    expect(postDoc).toHaveBeenCalledExactlyOnceWith(document.path, document.html);
    expect(createDocVersion).toHaveBeenCalledExactlyOnceWith(document.path, 'Pre-generation backup');
    expect(result.qa.pass).toBe(true);
  });

  it.each([
    ['edited', currentHtml, '<main>Someone else edited this</main>'],
    ['deleted', currentHtml, null],
    ['newly created', null, currentHtml],
  ])('does not overwrite a document %s after review', async (_, baseline, latest) => {
    vi.mocked(readDoc).mockResolvedValueOnce(baseline);
    const review = await reviewDocument(document);
    vi.mocked(readDoc).mockResolvedValue(latest);
    await expect(writeReviewedDocument(review)).rejects.toThrow('DA source changed since comparison');
    expect(postDoc).not.toHaveBeenCalled();
    expect(createDocVersion).not.toHaveBeenCalled();
  });

  it('rechecks source after backup and prevents a write if it changed meanwhile', async () => {
    const review = await reviewDocument(document);
    vi.mocked(readDoc).mockResolvedValueOnce(currentHtml).mockResolvedValueOnce('<main>Changed during backup</main>');
    await expect(writeReviewedDocument(review)).rejects.toThrow('Nothing was overwritten');
    expect(createDocVersion).toHaveBeenCalled();
    expect(postDoc).not.toHaveBeenCalled();
  });

  it('creates a reviewed new document without backing up a nonexistent file', async () => {
    vi.mocked(readDoc).mockResolvedValue(null);
    const review = await reviewDocument(document);
    expect(review.comparison.status).toBe('new');
    await writeReviewedDocument(review);
    expect(createDocVersion).not.toHaveBeenCalled();
    expect(postDoc).toHaveBeenCalledExactlyOnceWith(document.path, document.html);
  });

  it('does not write when comparison, the final source read, or backup fails', async () => {
    vi.mocked(readDoc).mockRejectedValueOnce(new Error('403: Forbidden'));
    await expect(reviewDocument(document)).rejects.toThrow('403');
    const review = await reviewDocument(document);
    vi.mocked(readDoc).mockRejectedValueOnce(new Error('401: Unauthorized'));
    await expect(writeReviewedDocument(review)).rejects.toThrow('401');
    vi.mocked(createDocVersion).mockRejectedValueOnce(new Error('Backup failed'));
    await expect(writeReviewedDocument(review)).rejects.toThrow('Backup failed');
    expect(postDoc).not.toHaveBeenCalled();
  });
});
