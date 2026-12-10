import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cat, readDoc, setToken } from './daApi';

beforeEach(() => setToken('test-token'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

describe('DA source reads', () => {
  it('treats 404 as missing for review while keeping cat failures explicit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response('', { status: 404, statusText: 'Not Found' }))));
    expect(await readDoc('/org/repo/file')).toBeNull();
    await expect(cat('/org/repo/file')).rejects.toThrow('404: Not Found');
  });

  it.each([401, 403])('never treats %i as a missing document', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Access denied', { status })));
    await expect(readDoc('/org/repo/file')).rejects.toThrow(`${status}: Access denied`);
  });

  it('propagates failed requests rather than classifying them as new', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network failure')));
    await expect(readDoc('/org/repo/file')).rejects.toThrow('Network failure');
  });
});
