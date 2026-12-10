import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, PREFERENCES_KEY, readPreferences, savePreferences } from './preferences';

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('saved generator settings', () => {
  it('restores only settings and strips any unrelated cached fields', () => {
    const preferences = {
      ...DEFAULT_PREFERENCES,
      templatePath: '/org/site/template',
      source: 'url' as const,
      jsonUrl: 'https://example.com/data.json',
      outputDir: '/org/site/drafts',
      slugColumn: 'name',
    };
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      version: 1, ...preferences, rows: [{ privateData: 'not retained' }], token: 'not-retained',
    }));
    const restored = readPreferences();
    expect(restored).toEqual({ preferences, error: null });
    savePreferences(restored.preferences);
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)!)).toEqual({ version: 1, ...preferences });
  });

  it.each([
    '{broken',
    JSON.stringify({ version: 2, ...DEFAULT_PREFERENCES }),
    JSON.stringify({ version: 1, ...DEFAULT_PREFERENCES, source: 'unknown' }),
  ])('reports malformed settings and uses safe defaults', (saved) => {
    localStorage.setItem(PREFERENCES_KEY, saved);
    const restored = readPreferences();
    expect(restored.preferences).toEqual(DEFAULT_PREFERENCES);
    expect(restored.error).toContain('could not be restored');
  });
});
