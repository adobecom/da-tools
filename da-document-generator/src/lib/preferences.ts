export const PREFERENCES_KEY = 'da-document-generator:preferences:v1';

export interface GeneratorPreferences {
  templatePath: string;
  source: 'file' | 'url';
  jsonUrl: string;
  outputDir: string;
  slugColumn: string;
}

export const DEFAULT_PREFERENCES: GeneratorPreferences = {
  templatePath: '/adobecom/da-express-milo/es/express/colors/default',
  source: 'file',
  jsonUrl: '',
  outputDir: '/adobecom/da-express-milo/drafts/maxn/color-test',
  slugColumn: '',
};

export function readPreferences(): { preferences: GeneratorPreferences; error: string | null } {
  try {
    const saved = window.localStorage.getItem(PREFERENCES_KEY);
    if (saved === null) return { preferences: DEFAULT_PREFERENCES, error: null };
    const value: unknown = JSON.parse(saved);
    if (!value || typeof value !== 'object'
      || !('version' in value) || value.version !== 1
      || !('templatePath' in value) || typeof value.templatePath !== 'string'
      || !('source' in value) || (value.source !== 'file' && value.source !== 'url')
      || !('jsonUrl' in value) || typeof value.jsonUrl !== 'string'
      || !('outputDir' in value) || typeof value.outputDir !== 'string'
      || !('slugColumn' in value) || typeof value.slugColumn !== 'string') {
      throw new Error('Saved input settings have an unsupported format.');
    }
    return {
      preferences: {
        templatePath: value.templatePath,
        source: value.source === 'url' ? 'url' : 'file',
        jsonUrl: value.jsonUrl,
        outputDir: value.outputDir,
        slugColumn: value.slugColumn,
      },
      error: null,
    };
  } catch {
    return {
      preferences: DEFAULT_PREFERENCES,
      error: 'Saved input settings could not be restored. Using defaults; this browser may block local storage.',
    };
  }
}

export function savePreferences(preferences: GeneratorPreferences): void {
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
    version: 1,
    templatePath: preferences.templatePath,
    source: preferences.source,
    jsonUrl: preferences.jsonUrl,
    outputDir: preferences.outputDir,
    slugColumn: preferences.slugColumn,
  }));
}
