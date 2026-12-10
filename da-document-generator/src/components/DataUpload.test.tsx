import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DataUpload from './DataUpload';

let root: Root;
let container: HTMLDivElement;
const url = 'https://example.com/data.json';
const onLoaded = vi.fn();
const onSelectionChange = vi.fn();
const onUrlLoaded = vi.fn();
const props = { rows: [], fileName: '', placeholders: [], selectedIds: new Set<string>(), onLoaded, onSelectionChange, onUrlLoaded };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
    Promise.resolve(new Response('[{"title":"Fresh data","slug":"example"}]', { status: 200 })),
  ));
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('remembered data sources', () => {
  it('reloads fresh JSON anonymously once, even in StrictMode, without caching rows', async () => {
    await act(async () => root.render(
      <StrictMode><DataUpload {...props} initialSource="url" initialUrl={url} /></StrictMode>,
    ));
    expect(onLoaded).toHaveBeenCalledExactlyOnceWith([{ _id: '0', title: 'Fresh data', slug: 'example' }], url);
    expect(onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(['0']));
    expect(onUrlLoaded).toHaveBeenCalledExactlyOnceWith(url);
    expect(fetch).toHaveBeenCalledWith(url, { cache: 'no-store', credentials: 'omit', signal: expect.any(AbortSignal) });
    expect(container.querySelector<HTMLInputElement>('#data-json-url')?.value).toBe(url);
  });

  it('does not reload on parent updates or fetch a URL when file mode was last used', async () => {
    await act(async () => root.render(<DataUpload {...props} initialSource="url" initialUrl={url} />));
    const requests = vi.mocked(fetch).mock.calls.length;
    await act(async () => root.render(<DataUpload {...props} initialSource="url" initialUrl="https://example.com/other.json" />));
    expect(fetch).toHaveBeenCalledTimes(requests);
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<DataUpload {...props} initialSource="file" initialUrl={url} />));
    expect(fetch).toHaveBeenCalledTimes(requests);
    expect(container.querySelector<HTMLInputElement>('input[type="file"]')?.value).toBe('');
  });

  it('shows failed automatic loads and allows explicit retry without saving a failed URL', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 403 }));
    await act(async () => root.render(<DataUpload {...props} initialSource="url" initialUrl={url} />));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('403: Access denied');
    expect(onLoaded).not.toHaveBeenCalled();
    expect(onUrlLoaded).not.toHaveBeenCalled();
    const form = container.querySelector('form');
    if (!form) throw new Error('Missing JSON form');
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(onLoaded).toHaveBeenCalledOnce();
    expect(onUrlLoaded).toHaveBeenCalledExactlyOnceWith(url);
  });
});
