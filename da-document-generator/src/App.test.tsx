import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { cat, checkDirectoryExists, createDocVersion, postDoc, readDoc, setToken } from './api/daApi';
import * as buildDoc from './lib/buildDoc';
import type { CsvRow } from './types';

vi.mock('./api/daApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./api/daApi')>(),
  cat: vi.fn(),
  checkDirectoryExists: vi.fn(),
  readDoc: vi.fn(),
  createDocVersion: vi.fn(),
  postDoc: vi.fn(),
}));

vi.mock('./components/DataUpload', () => ({
  default: ({ onLoaded, onSelectionChange }: {
    onLoaded: (rows: CsvRow[], fileName: string) => void;
    onSelectionChange: (ids: Set<string>) => void;
  }) => (
    <button onClick={() => {
      onLoaded([{ _id: '1', title: 'Proposed title', slug: 'target' }], 'test.csv');
      onSelectionChange(new Set(['1']));
    }}>Load test data</button>
  ),
}));

let root: Root;
let container: HTMLDivElement;
const currentHtml = '<main><p>Existing title</p></main>';

function button(label: string) {
  const found = Array.from(container.querySelectorAll('button')).find((element) => element.textContent === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

async function prepare() {
  await act(async () => root.render(<App />));
  await act(async () => vi.advanceTimersByTimeAsync(450));
  await act(async () => button('Load test data').click());
  await act(async () => vi.advanceTimersByTimeAsync(450));
  const select = container.querySelector('select');
  if (!select) throw new Error('Missing document-name column selector');
  await act(async () => {
    select.value = 'slug';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setToken('test-token');
  vi.mocked(cat).mockResolvedValue('<main><p>{{title}}</p></main>');
  vi.mocked(checkDirectoryExists).mockResolvedValue({ valid: true });
  vi.mocked(readDoc).mockResolvedValue(currentHtml);
  vi.mocked(createDocVersion).mockResolvedValue();
  vi.mocked(postDoc).mockResolvedValue({ source: { editUrl: 'https://da.live/edit#/org/repo/file' } });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setToken(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('pre-generation review UI', () => {
  it('shows the side-by-side diff without writes, then writes the frozen reviewed output', async () => {
    const builder = vi.spyOn(buildDoc, 'buildBakedDoc');
    await prepare();
    expect(button('Generate 1 row').disabled).toBe(false);
    await act(async () => button('View diff').click());
    const panel = container.querySelector('[aria-label="Content diff"]');
    expect(panel?.textContent).toContain('Current DA content');
    expect(panel?.textContent).toContain('Existing title');
    expect(panel?.textContent).toContain('Proposed title');
    expect(postDoc).not.toHaveBeenCalled();
    expect(createDocVersion).not.toHaveBeenCalled();
    const reviewedHtml = builder.mock.results.at(-1)?.value;
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    await act(async () => button('Generate 1 row').click());
    expect(postDoc).toHaveBeenCalledExactlyOnceWith(
      '/adobecom/da-express-milo/drafts/maxn/color-test/target', reviewedHtml,
    );
    expect(container.textContent).toContain('Reset results to prepare and review another generation');
  });

  it('disables generation for denied reads and enables it only after a successful refresh', async () => {
    vi.mocked(readDoc).mockRejectedValueOnce(new Error('403: Forbidden'));
    await prepare();
    expect(container.textContent).toContain('Comparison failed');
    expect(container.textContent).toContain('403: Forbidden');
    expect(button('Generate 1 row').disabled).toBe(true);
    await act(async () => button('Refresh comparison').click());
    expect(button('Generate 1 row').disabled).toBe(false);
    expect(postDoc).not.toHaveBeenCalled();
  });
});
