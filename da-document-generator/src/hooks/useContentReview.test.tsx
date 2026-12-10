import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDoc, postDoc } from '../api/daApi';
import type { ProposedDocument } from '../lib/contentReview';
import { useContentReview } from './useContentReview';

vi.mock('../api/daApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/daApi')>(),
  readDoc: vi.fn(),
  postDoc: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;
let latest: ReturnType<typeof useContentReview> | undefined;
const proposal = { id: '1', path: '/org/repo/file', html: '<main>Proposed</main>' };

function Harness({ documents, enabled }: { documents: ProposedDocument[]; enabled: boolean }) {
  latest = useContentReview(documents, enabled);
  return null;
}

function current() {
  if (!latest) throw new Error('Review hook was not rendered');
  return latest;
}

async function render(documents: ProposedDocument[], enabled = true) {
  await act(async () => root.render(<Harness documents={documents} enabled={enabled} />));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  latest = undefined;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(readDoc).mockResolvedValue('<main>Current</main>');
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('content review lifecycle', () => {
  it.each([
    ['content', { ...proposal, html: '<main>Changed proposal</main>' }],
    ['output path', { ...proposal, path: '/org/repo/new-path' }],
  ])('invalidates changed %s and ignores late responses from an older plan', async (_, changed) => {
    let finishOld: ((html: string) => void) | undefined;
    vi.mocked(readDoc).mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    await render([proposal]);
    expect(current().ready).toBe(false);
    await render([changed]);
    expect(current().ready).toBe(true);
    const review = current().reviews['1'];
    expect(review.status === 'ready' && review.document).toEqual(changed);
    await act(async () => finishOld?.('<main>Stale response</main>'));
    expect(current().reviews['1']).toEqual(review);
    expect(postDoc).not.toHaveBeenCalled();
  });

  it('blocks failed comparisons and refreshes them without writing', async () => {
    vi.mocked(readDoc).mockRejectedValueOnce(new Error('403: Forbidden'));
    await render([proposal]);
    expect(current().ready).toBe(false);
    expect(current().reviews['1']).toEqual({ status: 'error', error: '403: Forbidden' });
    await act(async () => current().refresh());
    expect(current().ready).toBe(true);
    expect(readDoc).toHaveBeenCalledTimes(2);
    expect(postDoc).not.toHaveBeenCalled();
  });

  it('does not fetch while disabled and rejects conflicting output paths', async () => {
    await render([proposal], false);
    expect(readDoc).not.toHaveBeenCalled();
    await render([proposal, { ...proposal, id: '2', html: '<main>Another proposal</main>' }]);
    expect(current().ready).toBe(false);
    expect(current().reviews['1'].status).toBe('error');
    expect(current().reviews['2'].status).toBe('error');
    expect(readDoc).not.toHaveBeenCalled();
  });
});
