import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { cat, checkDirectoryExists, createDocVersion, postDoc, readDoc, setToken } from './api/daApi';
import * as buildDoc from './lib/buildDoc';
import type { CsvRow } from './types';
import { DEFAULT_PREFERENCES, PREFERENCES_KEY } from './lib/preferences';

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
      onLoaded(importedRows, 'test.csv');
      onSelectionChange(new Set(importedRows.map((row) => row._id)));
    }}>Load test data</button>
  ),
}));

let root: Root;
let container: HTMLDivElement;
const currentHtml = '<main><p>Existing title</p></main>';
let importedRows: CsvRow[];

function changeInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('Input value setter is unavailable');
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function button(label: string) {
  const found = Array.from(container.querySelectorAll('button')).find((element) => element.textContent === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

async function toggleOnlyChanges() {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Generate only new or changed documents"]');
  if (!input) throw new Error('Missing selective-generation option');
  await act(async () => input.click());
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
  localStorage.clear();
  importedRows = [{ _id: '1', title: 'Proposed title', slug: 'target' }];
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
  localStorage.clear();
});

describe('remembered input settings', () => {
  it('saves template/output inputs and restores the column after re-upload without caching data', async () => {
    await prepare();
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])'));
    const template = inputs[0];
    const output = inputs[1];
    await act(async () => changeInput(template, '/org/site/my-template'));
    await act(async () => changeInput(output, '/org/site/drafts'));
    await act(async () => vi.advanceTimersByTimeAsync(450));
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY)!);
    expect(saved).toMatchObject({ templatePath: '/org/site/my-template', outputDir: '/org/site/drafts', slugColumn: 'slug' });
    expect(Object.keys(saved).sort()).toEqual(['jsonUrl', 'outputDir', 'slugColumn', 'source', 'templatePath', 'version']);
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<App />));
    expect(container.querySelector('input')?.value).toBe('/org/site/my-template');
    expect(container.querySelector('select')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(450));
    await act(async () => button('Load test data').click());
    await act(async () => vi.advanceTimersByTimeAsync(450));
    expect(container.querySelector('select')?.value).toBe('slug');
    expect(button('Generate 1 row').disabled).toBe(false);
    expect(readDoc).toHaveBeenCalledWith('/org/site/drafts/target', expect.any(AbortSignal));
  });

  it.each(['missing', 'incomplete'])('blocks a %s remembered document-name column', async (kind) => {
    if (kind === 'incomplete') importedRows = [{ _id: '1', title: 'Title', slug: '' }];
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      version: 1, ...DEFAULT_PREFERENCES, slugColumn: kind === 'missing' ? 'old-column' : 'slug',
    }));
    await act(async () => root.render(<App />));
    await act(async () => vi.advanceTimersByTimeAsync(450));
    await act(async () => button('Load test data').click());
    await act(async () => vi.advanceTimersByTimeAsync(450));
    expect(button('Generate 1 row').disabled).toBe(true);
    expect(readDoc).not.toHaveBeenCalled();
    expect(container.textContent).toContain(kind === 'missing' ? 'not in this data' : 'Every selected row needs a value');
  });

  it('reports blocked storage while retaining usable inputs', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    await act(async () => root.render(<App />));
    expect(container.textContent).toContain('could not be restored');
    const input = container.querySelector('input');
    if (!input) throw new Error('Missing template input');
    await act(async () => changeInput(input, '/org/site/another-template'));
    expect(input.value).toBe('/org/site/another-template');
    expect(container.textContent).toContain('could not be saved');
    expect(postDoc).not.toHaveBeenCalled();
  });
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

  it('generates only new/changed paths and skips unchanged paths without backups or writes', async () => {
    importedRows = [
      { _id: '1', title: 'Same title', slug: 'same' },
      { _id: '2', title: 'Changed title', slug: 'changed' },
      { _id: '3', title: 'New title', slug: 'new' },
    ];
    vi.mocked(readDoc).mockImplementation(async (path) => {
      if (path.endsWith('/same')) return '<main><p>Same title</p></main>';
      if (path.endsWith('/changed')) return '<main><p>Old title</p></main>';
      if (path.endsWith('/new')) return null;
      throw new Error(`Unexpected source path: ${path}`);
    });
    await prepare();
    expect(button('Generate 3 rows').disabled).toBe(false);
    await toggleOnlyChanges();
    expect(button('Generate 2 rows').disabled).toBe(false);
    expect(container.textContent).toContain('1 unchanged will be skipped');
    vi.mocked(readDoc).mockClear();
    await act(async () => button('Generate 2 rows').click());
    const base = '/adobecom/da-express-milo/drafts/maxn/color-test';
    expect(vi.mocked(postDoc).mock.calls.map(([path]) => path).sort()).toEqual([`${base}/changed`, `${base}/new`]);
    expect(createDocVersion).toHaveBeenCalledExactlyOnceWith(`${base}/changed`, 'Pre-generation backup');
    expect(vi.mocked(readDoc).mock.calls.some(([path]) => path.endsWith('/same'))).toBe(false);
    expect(container.textContent).toContain('1 unchanged skipped');
    const skippedRow = Array.from(container.querySelectorAll('tbody > tr')).find((row) => row.textContent?.includes(`${base}/same`));
    expect(skippedRow?.textContent).toContain('Skipped');
    expect(skippedRow?.textContent).not.toContain('Updated');
    expect(skippedRow?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(true);
    const selectAll = container.querySelector<HTMLInputElement>('input[aria-label="Select all rows"]');
    if (!selectAll) throw new Error('Missing select-all checkbox');
    await act(async () => selectAll.click());
    expect(container.textContent).toContain('2 selected');
    expect(button('Preview 2 documents').disabled).toBe(false);
    expect(button('Delete 2 documents').disabled).toBe(false);
  });

  it('shows no work for all-unchanged content but preserves default generation when the option is off', async () => {
    vi.mocked(readDoc).mockResolvedValue('<main><p>Proposed title</p></main>');
    await prepare();
    await toggleOnlyChanges();
    expect(button('Generate 0 rows').disabled).toBe(true);
    expect(container.textContent).toContain('All selected documents are unchanged. Nothing to generate.');
    expect(postDoc).not.toHaveBeenCalled();
    expect(createDocVersion).not.toHaveBeenCalled();
    await toggleOnlyChanges();
    expect(button('Generate 1 row').disabled).toBe(false);
    await act(async () => button('Generate 1 row').click());
    expect(postDoc).toHaveBeenCalledOnce();
    expect(createDocVersion).toHaveBeenCalledOnce();
  });

  it('does not let selective generation bypass a failed comparison', async () => {
    vi.mocked(readDoc).mockRejectedValueOnce(new Error('403: Forbidden'));
    await prepare();
    await toggleOnlyChanges();
    expect(button('Generate 0 rows').disabled).toBe(true);
    expect(container.textContent).toContain('Comparison failed');
    expect(container.textContent).not.toContain('Nothing to generate.');
    expect(postDoc).not.toHaveBeenCalled();
    expect(createDocVersion).not.toHaveBeenCalled();
  });
});
